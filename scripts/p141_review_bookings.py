"""Exercise the existing reservation core in the single-use integration fixture."""
import re
from subprocess import PIPE, Popen
from uuid import UUID

from p141_stop_release_delta import (actor, end_tx, env, open_tx, owner, pinned,
                                     prop, psql, require, sql)


def booking_schema():
    # The isolated listing fixture does not contain the reservation module.
    # Add only row types and fields used by the baseline reserve path. No
    # substitute reservation logic, live accounts, payment or external calls.
    source = pinned('scripts/fixtures/owner_pro_supabase_baseline.sql',
                    'eaceb8968ad4854d5b942149193005cac267ff4c')
    definitions = []
    for name in ('bite_staff_defaults', 'bite_staff_permissions', 'bite_staff_can',
                 'bite_can', 'bite_check_room_timing', 'bite_property_command_before_staff_permissions'):
        start = 'CREATE OR REPLACE FUNCTION private.'+name+'('
        require(source.count(start) == 1, 'Ambiguous baseline function')
        body = source[source.index(start):]
        end = re.search(r'\$function\$\s*;', body)
        require(end and body[:end.end()].count('$function$') == 2, 'Incomplete function')
        definitions.append(body[:end.end()])
    return """
BEGIN;
CREATE TABLE public.bite_property_staff_permissions(property_id uuid,user_id uuid,permissions text[]);
CREATE TABLE public.bite_property_commands(property_id uuid,request_id uuid,action text,payload jsonb,
 result jsonb,created_by uuid,created_at timestamptz,PRIMARY KEY(property_id,request_id));
CREATE TABLE public.bite_property_audit(property_id uuid,actor_id uuid,action text,entity_id uuid,request_id uuid);
CREATE TABLE public.bite_service_tasks(id uuid,property_id uuid,kind text);
CREATE TABLE public.bite_folio_refund_requests(id uuid);
CREATE TABLE public.orders(id uuid);
CREATE TABLE public.bite_folio_entries(id uuid);
CREATE TABLE public.bite_folios(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),property_id uuid,
 stay_id uuid UNIQUE,checkout_policy jsonb);
ALTER TABLE public.bite_properties ADD COLUMN tax_profile jsonb DEFAULT '{}',
 ADD COLUMN hotel_policy jsonb DEFAULT '{}';
ALTER TABLE public.bite_rooms ADD COLUMN nightly_rate numeric DEFAULT 1200;
ALTER TABLE public.bite_stays ALTER COLUMN id SET DEFAULT gen_random_uuid(),
 ALTER COLUMN status SET DEFAULT 'reserved', ADD COLUMN guest_id uuid, ADD COLUMN adults integer,
 ADD COLUMN children integer, ADD COLUMN nightly_rate numeric, ADD COLUMN room_tax_rate numeric,
 ADD COLUMN compliance_note text, ADD COLUMN policy_snapshot jsonb,
 ADD COLUMN standard_checkout_at timestamptz, ADD COLUMN booking_source text,
 ADD COLUMN booking_reference text;
ALTER TABLE private.bite_customer_stay_requests ENABLE ROW LEVEL SECURITY;
""" + '\n'.join(definitions) + """
REVOKE ALL ON FUNCTION private.bite_staff_defaults(text),private.bite_staff_permissions(uuid),
 private.bite_staff_can(uuid,text),private.bite_can(uuid,text),
 private.bite_check_room_timing(uuid,uuid,date,date,uuid),
 private.bite_property_command_before_staff_permissions(uuid,text,jsonb,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
"""


class ConcurrentBookings:
    """Start three writers together inside the observed activation window."""
    def __init__(self, tag, cancel):
        self.tag = tag+'_book'
        self.total = 1 if cancel else 2
        day = 7 if cancel else 10
        self.gate = None
        self.children = []
        self.cases = [f"""SET LOCAL request.jwt.claim.sub={owner};
SELECT private.bite_property_command_before_staff_permissions({prop},'reserve',
 jsonb_build_object('guest_id','bbbbaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa{i}',
 'room_id','aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa','arrival',current_date+{day},
 'departure',current_date+{day+1},'adults',2,'nightly_rate',1200),
 '40000000-0000-4000-8000-0000000000{self.total}{i}') ->> 'id';""" for i in (1, 2)]
        self.cases.append(actor("'55555555-5555-4555-8555-555555555555'")+f"""
SELECT public.bite_customer_stay_request('50000000-0000-4000-8000-00000000000{self.total}',
 {prop},'Suite',current_date+{day},current_date+{day+1},2,0,'CI Only','0000000000',2000);""")

    def start(self):
        self.gate, _ = open_tx('SELECT pg_advisory_xact_lock(141490);')
        for stmt in self.cases:
            self.children.append(Popen(psql+['-c', 'BEGIN; SELECT pg_advisory_xact_lock_shared(141490); '
                                       +stmt+' COMMIT;'], text=True, stdout=PIPE, stderr=PIPE,
                                       env={**env, 'PGAPPNAME': self.tag,
                                            'PGOPTIONS': '-c statement_timeout=1800 -c lock_timeout=1400'}))

    def finished(self, waiting):
        if self.gate is not None and waiting == '3':
            end_tx(self.gate, 'COMMIT')
            self.gate = None
        return self.gate is None and len(self.children)==3 and all(p.poll() is not None for p in self.children)

    def verify(self):
        successes = []
        for i, child in enumerate(self.children):
            out, err = child.communicate(timeout=2)
            if child.returncode:
                require(i<2 and 'Room already reserved for these dates' in err, err)
            else:
                successes.append(i)
                # Reuse the same keys after activation, including a switch
                # from the legacy public request wrapper to the reviewed one.
                sql('BEGIN;'+self.cases[i]+'COMMIT;', expected=str(UUID(out.strip())))
        require(len(successes)==2 and 2 in successes, 'Booking conflict or request was lost')
        for table in ('public.bite_stays','public.bite_folios','public.bite_property_commands',
                      'public.bite_property_audit','private.bite_customer_stay_requests'):
            sql('SELECT count(*) FROM '+table+';', expected=str(self.total))
        sql("""SELECT count(*) FROM public.bite_stays s JOIN public.bite_folios f ON f.stay_id=s.id
          JOIN public.bite_property_audit a ON a.entity_id=s.id
          JOIN public.bite_property_commands c ON c.request_id=a.request_id
          WHERE s.status='reserved' AND c.action='reserve' AND c.result->>'id'=s.id::text;
          SELECT count(*) FROM private.bite_customer_stay_requests WHERE status='pending';""",
            expected=f'{self.total}\n{self.total}')
        print('NEW_BOOKINGS', self.tag, 'one_reservation one_conflict one_request retries_idempotent')

    def close(self):
        if self.gate is not None and self.gate.poll() is None:
            end_tx(self.gate, 'ROLLBACK')
        for child in self.children:
            if child.poll() is None:
                child.kill()
                child.communicate(timeout=2)
