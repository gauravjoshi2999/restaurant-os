-- Synthetic fixture only: previously executed inside the empty, network-disabled
-- bite-recovery-lab. Never feed actual Vault exports or run on production.
-- No permanent functions, test records, or secret values are returned.
begin;
do $guard$
begin
 if exists(select 1 from vault.secrets) or exists(select 1 from auth.users) or exists(select 1 from cron.job) or exists(select 1 from pg_extension where extname='pg_net') then
   raise exception 'Synthetic recovery isolation guard failed';
 end if;
end $guard$;
create function pg_temp.bite_vault_recreate_fixture(payload jsonb)
returns text language plpgsql set search_path=pg_catalog as $fn$
declare rec jsonb; matched integer; created integer:=0;
begin
 if jsonb_typeof(payload) is distinct from 'array' then raise exception using errcode='22023',message='Invalid synthetic fixture';end if;
 if jsonb_array_length(payload)<>4 or exists(
  select 1 from jsonb_array_elements(payload) r
  where jsonb_typeof(r) is distinct from 'object' or
   jsonb_typeof(r->'name') is distinct from 'string' or
   jsonb_typeof(r->'value') is distinct from 'string' or
   coalesce(r->>'name','') !~ '^bite_qa_restore_[1-4]$' or
   coalesce(r->>'value','') !~ '^synthetic-[a-z]+$'
 ) or (select count(distinct r->>'name') from jsonb_array_elements(payload) r)<>4 then
  raise exception using errcode='22023',message='Invalid synthetic fixture';
 end if;
 lock table vault.secrets in share row exclusive mode;
 if exists(select 1 from vault.secrets s where not exists(select 1 from jsonb_array_elements(payload) r where r->>'name'=s.name)) then
  raise exception using errcode='23505',message='Unexpected existing Vault records';
 end if;
 select count(*) into matched from vault.decrypted_secrets s join jsonb_array_elements(payload) r on s.name=r->>'name' where s.decrypted_secret=r->>'value';
 if matched=4 and (select count(*) from vault.secrets)=4 then return 'REPLAY'; end if;
 if exists(select 1 from vault.secrets) then raise exception using errcode='23505',message='Partial or conflicting Vault state'; end if;
 for rec in select value from jsonb_array_elements(payload) loop
  perform vault.create_secret(rec->>'value',rec->>'name','Synthetic recovery fixture only');
  created:=created+1;
 end loop;
 if created<>4 or (select count(*) from vault.decrypted_secrets s join jsonb_array_elements(payload) r on s.name=r->>'name' where s.decrypted_secret=r->>'value')<>4 then
  raise exception 'Synthetic recreation parity failed';
 end if;
 return 'CREATED';
end $fn$;
do $qa$
declare fixture jsonb:='[{"name":"bite_qa_restore_1","value":"synthetic-one"},{"name":"bite_qa_restore_2","value":"synthetic-two"},{"name":"bite_qa_restore_3","value":"synthetic-three"},{"name":"bite_qa_restore_4","value":"synthetic-four"}]';
 original_ids uuid[]; blocked boolean:=false;
begin
 begin
  perform pg_temp.bite_vault_recreate_fixture(jsonb_set(fixture,'{3,name}','"bite_qa_restore_1"'));
 exception when sqlstate '22023' then blocked:=true;end;
 if not blocked or exists(select 1 from vault.secrets) then raise exception 'Duplicate fixture acceptance';end if;
 perform vault.create_secret('synthetic-conflict','bite_qa_restore_2','Synthetic collision only');
 blocked:=false;
 begin perform pg_temp.bite_vault_recreate_fixture(fixture);
 exception when unique_violation then blocked:=true;end;
 if not blocked or (select count(*) from vault.secrets)<>1 or not exists(select 1 from vault.decrypted_secrets where name='bite_qa_restore_2' and decrypted_secret='synthetic-conflict') then raise exception 'Partial collision changed target';end if;
 delete from vault.secrets where name='bite_qa_restore_2';
 begin
  if pg_temp.bite_vault_recreate_fixture(fixture)<>'CREATED' then raise exception 'Expected fresh creation';end if;
  raise exception using errcode='P0099',message='Synthetic interruption after recreation';
 exception when sqlstate 'P0099' then null;end;
 if exists(select 1 from vault.secrets) then raise exception 'Failed transaction left records';end if;
 if pg_temp.bite_vault_recreate_fixture(fixture)<>'CREATED' then raise exception 'Expected fresh creation';end if;
 select array_agg(id order by name) into original_ids from vault.secrets;
 if pg_temp.bite_vault_recreate_fixture(fixture)<>'REPLAY' or (select array_agg(id order by name) from vault.secrets) is distinct from original_ids then raise exception 'Identical retry created duplicates';end if;
 blocked:=false;
 begin perform pg_temp.bite_vault_recreate_fixture(jsonb_set(fixture,'{0,value}','"synthetic-changed"'));
 exception when unique_violation then blocked:=true;end;
 if not blocked or (select array_agg(id order by name) from vault.secrets) is distinct from original_ids or not exists(select 1 from vault.decrypted_secrets where name='bite_qa_restore_1' and decrypted_secret='synthetic-one') then raise exception 'Conflicting retry changed target';end if;
end $qa$;
select 'PASS duplicate input, partial collision, interrupted transaction rollback, clean creation, same replay, conflicting replay' as evidence;
rollback;
