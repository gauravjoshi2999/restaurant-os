-- Reviewed candidate only: apply after isolated recovery and approval.
-- Existing sandbox draft is the only canonical source. No real ledger or refund job writes.
begin;
alter table public.bite_sandbox_order_drafts
 add column sandbox_refunded_paise bigint not null default 0,
 add column sandbox_refund_revision bigint not null default 0;
alter table public.bite_sandbox_order_drafts drop constraint bite_sandbox_order_drafts_payment_status_check;
alter table public.bite_sandbox_order_drafts add constraint bite_sandbox_order_drafts_payment_status_check
 check(payment_status in ('unpaid','pending','sandbox_paid','failed','sandbox_refund_pending','sandbox_partially_refunded','sandbox_refunded','sandbox_refund_review'));
alter table public.bite_sandbox_order_drafts add constraint bite_sandbox_refund_evidence_check check(
 sandbox_refunded_paise>=0 and sandbox_refunded_paise<=payable_amount*100 and sandbox_refund_revision>=0
 and (case payment_status
  when 'sandbox_refunded' then sandbox_refunded_paise=payable_amount*100 and sandbox_refund_revision>0
  when 'sandbox_partially_refunded' then sandbox_refunded_paise>0 and sandbox_refunded_paise<payable_amount*100 and sandbox_refund_revision>0
  when 'sandbox_refund_pending' then sandbox_refunded_paise<payable_amount*100 and sandbox_refund_revision>0
  when 'sandbox_refund_review' then sandbox_refunded_paise=0 and sandbox_refund_revision>0
  else sandbox_refunded_paise=0 and sandbox_refund_revision=0 end)
);
-- Prevent stale Edge versions or concurrent verification from reviving a refunded draft.
create function public.bite_sandbox_refund_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if old.payment_status in ('sandbox_refund_pending','sandbox_partially_refunded','sandbox_refunded','sandbox_refund_review') then
  if new.payment_status not in ('sandbox_refund_pending','sandbox_partially_refunded','sandbox_refunded','sandbox_refund_review')
    or new.sandbox_refunded_paise<old.sandbox_refunded_paise or new.sandbox_refund_revision<old.sandbox_refund_revision
    or (old.payment_status='sandbox_refunded' and new.payment_status<>'sandbox_refunded')
    or new.fulfillment_status is distinct from old.fulfillment_status
    or new.customer_id is distinct from old.customer_id or new.restaurant_id is distinct from old.restaurant_id
    or new.payable_amount is distinct from old.payable_amount then raise exception 'Sandbox refund evidence cannot be reversed or fulfilled';end if;
 end if;
 if (new.payment_status is distinct from old.payment_status or new.sandbox_refunded_paise is distinct from old.sandbox_refunded_paise)
  and new.payment_status in ('sandbox_refund_pending','sandbox_partially_refunded','sandbox_refunded','sandbox_refund_review')
  and new.sandbox_refund_revision<>old.sandbox_refund_revision+1 then raise exception 'Sandbox refund revision mismatch';end if;
 return new;
end $$;
revoke all on function public.bite_sandbox_refund_guard() from public,anon,authenticated;
create trigger bite_sandbox_refund_guard before update on public.bite_sandbox_order_drafts
 for each row execute function public.bite_sandbox_refund_guard();
-- Keep existing invoker RPC shape, ownership scope and caller grants.
create or replace function public.bite_my_sandbox_orders()
 returns table(draft_id uuid,created_at timestamptz,payable_amount numeric,delivery_type text,payment_status text,fulfillment_status text,items jsonb)
 language sql set search_path='' as $$
select d.id,d.created_at,d.payable_amount,d.delivery_type,d.payment_status,d.fulfillment_status,
coalesce((select jsonb_agg(jsonb_build_object('name',coalesce(m.name,'Unavailable item'),'quantity',coalesce((v.item->>'quantity')::numeric,0)) order by v.ordinality)
from jsonb_array_elements(d.items) with ordinality as v(item,ordinality)
left join public.menu_items m on m.id=(v.item->>'menu_item_id')::uuid and m.restaurant_id=d.restaurant_id),'[]'::jsonb)
from public.bite_sandbox_order_drafts d where d.customer_id=auth.uid() and d.payment_status in
('sandbox_paid','sandbox_refund_pending','sandbox_partially_refunded','sandbox_refunded','sandbox_refund_review') order by d.created_at desc limit 50
$$;
revoke all on function public.bite_my_sandbox_orders() from public,anon;
grant execute on function public.bite_my_sandbox_orders() to authenticated,service_role;
commit;
