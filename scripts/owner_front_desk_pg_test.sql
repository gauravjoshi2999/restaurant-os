-- Synthetic data only. Exercise the public API under actual authenticated roles.
begin;
set local request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
create temp table front_desk_fixture(key text primary key,value uuid not null);
grant select on front_desk_fixture to authenticated;

do $$
declare
 p uuid:=public.bite_create_property('Synthetic Front Desk','hotel',gen_random_uuid());
 g uuid;
 r uuid;
 s uuid;
 f uuid;
 day date:=(now() at time zone 'Asia/Kolkata')::date;
 label text;
begin
 insert into public.bite_guests(property_id,full_name,phone) values(p,'Original guest','7777777771') returning id into g;
 insert into front_desk_fixture values('property',p),('guest',g);
 foreach label in array array['empty','paid','online','locked'] loop
  insert into public.bite_rooms(property_id,number,room_type,nightly_rate) values(p,label,'Double',1000) returning id into r;
  insert into public.bite_stays(property_id,guest_id,room_id,arrival,departure,adults,nightly_rate,status,checked_in_at,booking_source,booking_reference,registration)
  values(p,g,r,day,day+1,1,1000,'in_house',now(),
   case when label='online' then 'external_booking' else 'walk_in' end,
   case when label='online' then 'OTA-QA' else '' end,
   '{"guest_snapshot":{"full_name":"Original guest"},"arrived_from":"Udaipur"}')
  returning id into s;
  insert into public.bite_folios(property_id,stay_id) values(p,s) returning id into f;
  insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,created_by)
   values(p,f,'charge','room','Room charge',1000,50,5,auth.uid());
  if label='paid' then
   insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,created_by)
   values(p,f,'advance','payment','Cash advance',100,'Cash',auth.uid());
  end if;
  insert into front_desk_fixture values(label,s),(label||'_room',r),(label||'_folio',f);
 end loop;
 perform public.bite_save_staff_access(p,'33333333-3333-4333-8333-333333333333','','manager',true,array['guest_register','guest_entry']);
end $$;

set local role authenticated;
do $$
declare
 p uuid:=(select value from front_desk_fixture where key='property');
 s uuid:=(select value from front_desk_fixture where key='empty');
 f uuid:=(select value from front_desk_fixture where key='empty_folio');
 r uuid:=(select value from front_desk_fixture where key='empty_room');
 g uuid:=(select value from front_desk_fixture where key='guest');
 request_id uuid:=gen_random_uuid();
 k text;
 payload jsonb;
 result jsonb;
begin
 payload:=jsonb_build_object('id',s,'reason','Correct spelling','expected_snapshot','{"full_name":"Original guest"}'::jsonb,
  'guest','{"full_name":"Corrected guest","phone":"7777777772","country":"India","address":"","email":"","id_type":"","id_last4":""}'::jsonb);
 result:=public.bite_front_desk_command(p,'correct_guest',payload,request_id);
 if public.bite_front_desk_command(p,'correct_guest',payload,request_id)<>result then raise exception 'Correction retry changed result';end if;
 if (select registration->'guest_snapshot'->>'full_name' from public.bite_stays where id=s) is distinct from 'Corrected guest'
 or (select registration->>'arrived_from' from public.bite_stays where id=s) is distinct from 'Udaipur'
 or (select full_name from public.bite_guests where id=g) is distinct from 'Original guest' then
  raise exception 'Correction did not stay scoped to the selected register snapshot';
 end if;
 begin
  perform public.bite_front_desk_command(p,'correct_guest',payload,gen_random_uuid());
  raise exception 'Stale snapshot accepted';
 exception when raise_exception then
  if sqlerrm not like 'Guest details changed.%' then raise;end if;
 end;
 for k in select key from front_desk_fixture where key in ('paid','online') loop
  begin
   perform public.bite_front_desk_command(p,'cancel_checkin',jsonb_build_object('id',(select value from front_desk_fixture where key=k),'reason','Entered wrong room'),gen_random_uuid());
   raise exception 'Unsafe cancellation accepted';
  exception when raise_exception then
   if sqlerrm not like 'This stay has bill activity.%' and sqlerrm not like 'Review the platform booking%' then raise;end if;
  end;
 end loop;
 payload:=jsonb_build_object('id',s,'reason','Guest declined room on arrival');
 request_id:=gen_random_uuid();
 result:=public.bite_front_desk_command(p,'cancel_checkin',payload,request_id);
 if public.bite_front_desk_command(p,'cancel_checkin',payload,request_id)<>result then raise exception 'Cancellation retry changed result';end if;
 if (select status from public.bite_stays where id=s) is distinct from 'cancelled'
 or (select registration->'front_desk_cancellation'->>'reason' from public.bite_stays where id=s) is distinct from 'Guest declined room on arrival'
 or (select status from public.bite_folios where id=f) is distinct from 'settled'
 or (select housekeeping from public.bite_rooms where id=r) is distinct from 'dirty'
 or (select count(*) from public.bite_folio_entries where folio_id=f)<>2
 or not exists(select 1 from public.bite_folio_entries where folio_id=f and kind='reversal' and amount=1000 and tax_amount=50 and reversal_of is not null)
 or (select count(*) from public.bite_property_audit where property_id=p and entity_id=s and action in ('front_desk_correct_guest','front_desk_cancel_checkin'))<>2 then
  raise exception 'Cancellation did not preserve the register, original charge and single audit trail';
 end if;
end $$;

reset role;
insert into public.bite_property_shift_closings(property_id,shift_date,opening_cash,counted_cash,expected_cash,difference,notes,snapshot,created_by,locked)
select value,(now() at time zone 'Asia/Kolkata')::date,0,0,0,0,'Synthetic closing','{}',auth.uid(),true from front_desk_fixture where key='property';

set local role authenticated;
do $$
declare
 p uuid:=(select value from front_desk_fixture where key='property');
 s uuid:=(select value from front_desk_fixture where key='locked');
 payload jsonb:=jsonb_build_object('id',s,'reason','Test locked cancellation');
begin
 begin
  perform public.bite_front_desk_command(p,'cancel_checkin',payload,gen_random_uuid());
  raise exception 'Closed business day accepted';
 exception when raise_exception then
  if sqlerrm not like 'This business day is locked.%' then raise;end if;
 end;
 perform set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
 begin
  perform public.bite_front_desk_command(p,'cancel_checkin',payload,gen_random_uuid());
  raise exception 'Unauthorized manager cancelled a stay';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
 begin
  perform public.bite_front_desk_command(p,'correct_guest',payload,gen_random_uuid());
  raise exception 'Unrelated property user edited a stay';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
