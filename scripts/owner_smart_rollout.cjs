'use strict';
const assert=require('node:assert/strict');
module.exports=async({admin,read,pid,owner,stay,rpc,pass,rejected,sign,other})=>{
 // Reduced historical fixture lacks the newer auth columns and subscription tables.
 // Install their queried fields and exercise the actual #513 predicate unmodified.
 const predicate=read('docs/sql/bite_precheck_auto_onboarding.sql').match(/create function private\.bite_pc_eligible[\s\S]*?from public,anon,authenticated,service_role;/)[0];
 const migration=read('docs/sql/smart_room_eligible_hotels.sql').replace(/^begin;|^commit;/gm,'');
 await admin(`
  alter table auth.users add column if not exists email_confirmed_at timestamptz,
    add column if not exists deleted_at timestamptz,add column if not exists is_anonymous boolean,add column if not exists banned_until timestamptz;
  create table private.bite_property_trials(property_id uuid,starts_at timestamptz,ends_at timestamptz);
  create table private.bite_paid_subscription_terms(property_id uuid,receipt_id uuid,starts_at timestamptz,ends_at timestamptz);
  create table private.bite_paid_subscription_attempts(id uuid,property_id uuid,status text);
  create table private.bite_paid_subscription_receipts(attempt_id uuid,verified_at timestamptz);
 `+predicate);
 await admin("update auth.users set email='room@example.invalid',email_confirmed_at=now() where id=$1",[owner]);
 await admin("insert into private.bite_property_trials values($1,now()-interval '1 day',now()+interval '1 day')",[pid]);
 await admin(migration);
 const issue=()=>rpc('bite_room_guest_issue_v1',[pid,stay.id]);
 const pilot=await issue();
 const view=token=>rpc('bite_room_guest_view_v1',[token]);
 await view(pilot.token);
 const second=(await admin('select id from public.bite_properties where id<>$1 limit 1',[pid]))[0].id;
 await admin('update private.bite_room_rollout set pilot=$1',[second]);
 await rejected('off by default outside original pilot',issue,/Smart Room permission denied/);
 await rejected('old session blocked by rollback',()=>view(pilot.token),/invalid or expired/);
 await admin('update private.bite_room_rollout set enabled=true');
 const workspace=()=>rpc('bite_owner_pro_hotel_workspace',[pid]);
 assert.ok((await workspace()).guest_service_inbox);
 const active=await issue();
 await rejected('replacing link invalidates prior token',()=>view(pilot.token),/invalid or expired/);
 await view(active.token);
 await sign(other);
 await rejected('nonmember cannot issue at another eligible hotel',issue,/denied/);
 await sign();
 await admin("update private.bite_property_trials set ends_at=now()");
 await rejected('expired trial blocks new links',issue,/denied/);
 await rejected('expired trial blocks existing guest token',()=>view(active.token),/invalid or expired/);
 assert.equal((await workspace()).guest_service_inbox,undefined);
 await admin("insert into private.bite_paid_subscription_terms values($1,$1,now()-interval '1 day',now()+interval '1 day')",[pid]);
 await admin("insert into private.bite_paid_subscription_attempts values($1,$1,'paid')",[pid]);
 await rejected('unverified subscription cannot unlock access',issue,/denied/);
 await admin("insert into private.bite_paid_subscription_receipts values($1,now())",[pid]);
 await issue();
 await admin('update private.bite_room_rollout set excluded=array[$1::uuid]',[pid]);
 await rejected('excluded hotel denied',issue,/denied/);
 await admin("update private.bite_room_rollout set excluded='{}'");
 await admin("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[owner]);
 await rejected('suspended owner cannot issue',issue,/denied/);
 await admin("update auth.users set banned_until=null where id=$1",[owner]);
 pass('trial and verified term, per-property rollback, replacement and membership boundaries');
};
