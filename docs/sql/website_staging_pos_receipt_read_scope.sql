-- Isolated website staging only. Never apply to production.
-- Read-after-write dependency of hosted 20261215172110; preserves all original 23 deltas and 31 guards.
-- No new business rows, identity, entitlement, payment, refund or raw financial writer grants.
begin;
do $pre$
begin
 if to_regprocedure('bite_partner_stage_private.website_operational_pos_issue(uuid,uuid,uuid,jsonb)') is null
 or to_regprocedure('bite_partner_stage_private.website_operational_room_issue(uuid,uuid,uuid,jsonb)') is null
 or to_regclass('bite_partner_stage_private.website_owner_identity') is null
 or (select count(*) from public.orders)<>4 or (select count(*) from public.order_financials)<>4 or (select count(*) from auth.users)<>3
 or exists(select 1 from public.bite_properties) or exists(select 1 from public.bite_property_outlets)
 or exists(select 1 from public.bite_owner_restaurant_requests) or exists(select 1 from private.owner_operation_requests)
 or exists(select 1 from public.restaurant_order_payments) or exists(select 1 from public.restaurant_order_refunds)
 or exists(select 1 from private.bite_paid_subscription_bill_usage) or exists(select 1 from private.bite_trial_pos_bills)
 or exists(select 1 from public.bite_folio_entries) or exists(select 1 from public.restaurant_employee_payments)
 or exists(select 1 from public.restaurant_supplier_payments) or exists(select 1 from private.owner_expense_allocations)
 then raise exception 'Scoped staging baseline changed';end if;
 if (select count(*) from pg_class c where c.relnamespace='public'::regnamespace and c.relname in('restaurant_customers','bite_owner_pos_issue_details','bite_owner_room_pos_snapshots','bite_pos_bill_service','restaurant_pos_visit_details','bite_owner_restaurant_requests') and c.relrowsecurity and not has_table_privilege('authenticated',c.oid,'select,insert,update,delete') and not has_table_privilege('anon',c.oid,'select,insert,update,delete'))<>6
 then raise exception 'Read surface or ACL changed';end if;
end $pre$;
create temp table receipt_before on commit drop as select
 (select md5(coalesce(string_agg(to_jsonb(o)::text,'|' order by o.id),'')) from public.orders o) order_digest,
 (select md5(coalesce(string_agg(to_jsonb(f)::text,'|' order by f.id),'')) from public.order_financials f) financial_digest,
 (select count(*) from auth.users) users;

-- Strict existing confirmed-session/approved outlet scope, never a new role.
create function bite_partner_stage_private.website_receipt_scope(p_restaurant uuid,p_property uuid,p_area text)
returns boolean language plpgsql stable security definer set search_path='' as $fn$
declare pid uuid;
begin
 if auth.uid() is null or p_restaurant is null or p_area is null or p_area not in ('pos','receipt') then return false;end if;
 select property_id into pid from public.bite_property_outlets where restaurant_id=p_restaurant;
 if pid is null or (p_property is not null and pid<>p_property) then return false;end if;
 begin
  perform bite_partner_stage_private.website_operational_scope(pid,p_restaurant);
 exception when insufficient_privilege then return false;
 end;
 return coalesce(private.bite_can(pid,'restaurant_pos'),false) and coalesce(private.bite_restaurant_staff_can(p_restaurant,'restaurant_pos'),false)
 or (p_area='receipt' and coalesce(private.bite_can(pid,'reporting'),false));
end $fn$;
-- Preserve old independent QA reads; restrict new linked-outlet records to
-- this exact approved POS scope even if a legacy permissive policy is wider.
create function bite_partner_stage_private.website_linked_receipt_boundary(p_restaurant uuid,p_channel text)
returns boolean language sql stable security definer set search_path='' as $fn$
 select case when exists(select 1 from public.bite_property_outlets o where o.restaurant_id=p_restaurant)
 then coalesce(p_channel like 'POS - %',false) and bite_partner_stage_private.website_receipt_scope(p_restaurant,null,'receipt')
 else true end
$fn$;
revoke all on function bite_partner_stage_private.website_receipt_scope(uuid,uuid,text),bite_partner_stage_private.website_linked_receipt_boundary(uuid,text) from public,anon,authenticated,service_role;
grant execute on function bite_partner_stage_private.website_receipt_scope(uuid,uuid,text),bite_partner_stage_private.website_linked_receipt_boundary(uuid,text) to authenticated;

create policy website_linked_pos_read_boundary on public.orders as restrictive for select to authenticated
 using (bite_partner_stage_private.website_linked_receipt_boundary(restaurant_id,channel));
create policy website_linked_pos_read_boundary on public.order_financials as restrictive for select to authenticated
 using (bite_partner_stage_private.website_linked_receipt_boundary(restaurant_id,channel));

drop policy owner_pos_issue_read on public.bite_owner_pos_issue_details;
drop policy owner_room_snapshot_read on public.bite_owner_room_pos_snapshots;
drop policy owner_restaurant_request_read on public.bite_owner_restaurant_requests;
create policy website_receipt_customer_read on public.restaurant_customers for select to authenticated
 using (status='Active' and bite_partner_stage_private.website_receipt_scope(restaurant_id,null,'pos'));
grant select(id,restaurant_id,full_name,phone,status) on public.restaurant_customers to authenticated;

create policy website_receipt_read on public.bite_owner_pos_issue_details for select to authenticated
 using (bite_partner_stage_private.website_receipt_scope(restaurant_id,property_id,'receipt')
 and exists(select 1 from public.orders o where o.id=bite_owner_pos_issue_details.order_id and o.restaurant_id=bite_owner_pos_issue_details.restaurant_id and o.channel like 'POS - %'));
grant select on public.bite_owner_pos_issue_details to authenticated;
create policy website_receipt_read on public.bite_owner_room_pos_snapshots for select to authenticated
 using (bite_partner_stage_private.website_receipt_scope(restaurant_id,property_id,'receipt')
 and exists(select 1 from public.orders o where o.id=bite_owner_room_pos_snapshots.order_id and o.restaurant_id=bite_owner_room_pos_snapshots.restaurant_id and o.channel like 'POS - %'));
grant select on public.bite_owner_room_pos_snapshots to authenticated;
create policy website_receipt_read on public.bite_pos_bill_service for select to authenticated
 using (bite_partner_stage_private.website_receipt_scope(restaurant_id,null,'receipt')
 and exists(select 1 from public.orders o where o.id=bite_pos_bill_service.order_id and o.restaurant_id=bite_pos_bill_service.restaurant_id and o.channel like 'POS - %'));
grant select on public.bite_pos_bill_service to authenticated;
create policy website_receipt_read on public.restaurant_pos_visit_details for select to authenticated
 using (bite_partner_stage_private.website_receipt_scope(restaurant_id,null,'receipt')
 and exists(select 1 from public.orders o where o.id=restaurant_pos_visit_details.order_id and o.restaurant_id=restaurant_pos_visit_details.restaurant_id and o.channel like 'POS - %'));
grant select on public.restaurant_pos_visit_details to authenticated;
create policy website_receipt_request_read on public.bite_owner_restaurant_requests for select to authenticated
 using (actor_id=auth.uid() and kind in ('pos.issue','room.issue') and result is not null
 and bite_partner_stage_private.website_receipt_scope(restaurant_id,property_id,'pos'));
grant select(request_id,restaurant_id,property_id,actor_id,kind,result) on public.bite_owner_restaurant_requests to authenticated;

-- Client can use the verified narrow projection; no hotel folio tables or
-- unrelated provider/refund/online history are newly granted.
do $patch$
declare src text; anchor text:=$a$'staged_owner_only',true,'taxable_pos',false$a$;
begin
 src:=pg_get_functiondef('bite_partner_stage_private.website_operational_restaurant_contract(uuid,uuid)'::regprocedure);
 if (length(src)-length(replace(src,anchor,'')))/length(anchor)<>1 then raise exception 'Contract anchor changed';end if;
 execute replace(src,anchor,$b$'staged_owner_only',true,'taxable_pos',false,'pos_receipt_read',true$b$);
end $patch$;

do $post$
begin
 if (select order_digest from receipt_before) is distinct from (select md5(coalesce(string_agg(to_jsonb(o)::text,'|' order by o.id),'')) from public.orders o)
 or (select financial_digest from receipt_before) is distinct from (select md5(coalesce(string_agg(to_jsonb(f)::text,'|' order by f.id),'')) from public.order_financials f)
 or (select users from receipt_before)<>(select count(*) from auth.users)
 or exists(select 1 from pg_class c where c.relnamespace='public'::regnamespace and c.relname in('restaurant_customers','bite_owner_pos_issue_details','bite_owner_room_pos_snapshots','bite_pos_bill_service','restaurant_pos_visit_details','bite_owner_restaurant_requests') and (not c.relrowsecurity or has_table_privilege('authenticated',c.oid,'insert,update,delete') or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('service_role',c.oid,'select,insert,update,delete')))
 or has_column_privilege('authenticated','public.bite_owner_restaurant_requests','payload','select')
 or has_column_privilege('authenticated','public.restaurant_customers','address','select')
 or not has_column_privilege('authenticated','public.bite_owner_restaurant_requests','result','select')
 or not has_column_privilege('authenticated','public.restaurant_customers','full_name','select')
 then raise exception 'Receipt read boundary mismatch or unexpected data change';end if;
end $post$;
set local role authenticated;
set local request.jwt.claims='{}';
do $deny$
begin
 if bite_partner_stage_private.website_receipt_scope('00000000-0000-0000-0000-000000000000',null,'receipt')
 or exists(select id from public.restaurant_customers)
 or exists(select 1 from public.bite_owner_pos_issue_details)
 or exists(select 1 from public.bite_owner_room_pos_snapshots)
 or exists(select 1 from public.bite_pos_bill_service)
 or exists(select 1 from public.restaurant_pos_visit_details)
 or exists(select request_id from public.bite_owner_restaurant_requests)
 then raise exception 'Missing-session receipt scope leaked';end if;
end $deny$;
reset role;
notify pgrst,'reload schema';
commit;
