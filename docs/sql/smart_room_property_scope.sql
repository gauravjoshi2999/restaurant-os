-- Run inside the same transaction as the three Smart Room modules.
-- The migration operator sets a single property ID locally. Bake that UUID
-- into the guards. Changing a session variable later cannot change the scope.
do $scope$
declare
 enabled_property uuid:=nullif(current_setting('bite.smart_room_property',true),'')::uuid;
 target regprocedure;
 definition text;
 revised text;
 marker text;
 tab text;
begin
 if enabled_property is null or not exists(select 1 from public.bite_properties where id=enabled_property) then
  raise exception 'Expected one existing hotel for Smart Room';
 end if;
 foreach tab in array array['bite_room_guest_sessions','bite_guest_assistance_requests','bite_guest_food_requests'] loop
  execute format('alter table private.%I add constraint smart_room_enabled_property check (property_id = %L::uuid)',tab,enabled_property);
 end loop;
 -- Scope issuance, staff intake and manual quoting as well as guest writes.
 -- Existing guest reads require an issued non-expired stay credential.
 foreach target in array array[
  'private.bite_room_guest_issue_v1(uuid,uuid)'::regprocedure,
  'private.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text)'::regprocedure,
  'private.bite_guest_food_manual_authorize_v1(uuid)'::regprocedure
 ] loop
  definition:=pg_get_functiondef(target);
  marker:=E'\nbegin\n';
  if array_length(string_to_array(definition,marker),1) is distinct from 2 then
   raise exception 'Unexpected Smart Room guard body for %',target;
  end if;
  revised:=replace(definition,marker,marker||format(
   ' if p_property is distinct from %L::uuid then raise exception ''Smart Room permission denied'' using errcode=''42501'';end if; ',enabled_property));
  execute revised;
  if pg_get_functiondef(target) is distinct from revised then raise exception 'Unexpected guard change';end if;
 end loop;
 -- Only the selected hotel gets the additional key in its existing response.
 target:='public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure;
 definition:=pg_get_functiondef(target);
 marker:='case when private.bite_can(p_property,''hotel_rooms'') then jsonb_build_object(''guest_service_inbox'',';
 if array_length(string_to_array(definition,marker),1) is distinct from 2 then raise exception 'Unknown inbox projection';end if;
 revised:=replace(definition,marker,replace(marker,'case when ',format('case when p_property = %L::uuid and ',enabled_property)));
 execute revised;
 if pg_get_functiondef(target) is distinct from revised
  or (select prosecdef from pg_proc where oid=target)
  or has_function_privilege('anon',target,'execute')
  or not has_function_privilege('authenticated',target,'execute') then
   raise exception 'Unexpected Owner workspace permissions';
 end if;
end $scope$;
