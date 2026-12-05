-- Make the existing restaurant updated_at column an authoritative CAS token.
-- No row backfill, role change, RLS change or new table-write privilege.
begin;

create function private.owner_professional_restaurant_revision()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  -- Ignore any caller-supplied NEW.updated_at, including NULL or future values.
  -- clock_timestamp() advances inside a transaction, unlike now(). The old
  -- value plus one microsecond also protects rows with a future legacy stamp.
  new.updated_at := greatest(
    pg_catalog.clock_timestamp(),
    coalesce(old.updated_at + interval '1 microsecond', '-infinity'::timestamptz)
  );
  return new;
end;
$function$;

revoke all on function private.owner_professional_restaurant_revision()
  from public, anon, authenticated;

-- Same-event PostgreSQL row triggers run by name. Existing Owner, Platform
-- Admin, identity, commission and publication guards must run before this.
create trigger zz_owner_professional_restaurant_revision
before update on public.restaurants
for each row execute function private.owner_professional_restaurant_revision();

comment on function private.owner_professional_restaurant_revision() is
  'Server-owned monotonically increasing restaurants.updated_at for optimistic concurrency; caller timestamps never determine the next revision.';
comment on trigger zz_owner_professional_restaurant_revision on public.restaurants is
  'Advance the shared revision after existing BEFORE UPDATE guards, including updates from legacy writers. Does not authorize an update.';

commit;
