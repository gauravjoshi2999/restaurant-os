-- Public property branding only; private guest documents never use this bucket.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('bite-property-logos','bite-property-logos',true,2097152,array['image/jpeg','image/png','image/webp'])
 on conflict(id) do nothing;
create policy bite_property_logo_public_read on storage.objects for select to public
 using(bucket_id='bite-property-logos');
create policy bite_property_logo_owner_insert on storage.objects for insert to authenticated
 with check(bucket_id='bite-property-logos' and case
  when name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp)$'
  then private.bite_can(split_part(name,'/',1)::uuid,'manage_modules') else false end);
-- New UUID paths keep previous logos immutable while any old receipt references exist.
commit;
