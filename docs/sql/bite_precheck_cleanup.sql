-- After migration, before opt-in. Use only the existing pg_cron installation.
begin;
do $$
begin
 if exists(select from cron.job where jobname='bite-pc-purge-v1') then raise exception 'Verify existing cleanup schedule';end if;
 perform cron.schedule('bite-pc-purge-v1','*/15 * * * *','select private.bite_pc_purge()');
end $$;
commit;
