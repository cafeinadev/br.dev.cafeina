create schema if not exists hub_auth;

create function hub_auth.restrict_signup(event jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when event #>> '{user,app_metadata,provider}' = 'github'
      and event #>> '{user,user_metadata,sub}' = '3335463'
      then '{}'::jsonb
    else '{"error":{"http_code":403,"message":"Esta conta não tem acesso a este HUB."}}'::jsonb
  end;
$$;

revoke all on schema hub_auth from public, anon, authenticated;
revoke all on function hub_auth.restrict_signup(jsonb) from public, anon, authenticated;
grant usage on schema hub_auth to supabase_auth_admin;
grant execute on function hub_auth.restrict_signup(jsonb) to supabase_auth_admin;
