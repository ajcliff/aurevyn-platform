-- Run on the PRODUCTION project after 1-schema-changes.sql and 2-seed-data.sql.
-- Signed-out visitors must not be able to call these functions through the public API.
-- Signed-in users keep access where row-level-security policies need it.
-- Safe to run twice; functions that do not exist in a project are skipped.
do $$
declare f text;
begin
  foreach f in array array[
    'approval_guard_decider()',
    'approval_guard_stage()',
    'approval_route_on_insert()',
    'department_head_changed()',
    'enforce_engine_seat_limit()',
    'is_org_admin_or_owner(uuid)',
    'trigger_on_invoice_update()',
    'trigger_on_new_org()',
    'notify_new_org()',
    'notify_overdue_invoice()'
  ] loop
    if to_regprocedure('public.' || f) is not null then
      execute format('grant execute on function public.%s to authenticated, service_role', f);
      execute format('revoke execute on function public.%s from public, anon', f);
    end if;
  end loop;
end $$;
