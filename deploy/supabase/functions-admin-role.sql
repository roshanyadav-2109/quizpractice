-- The cloud project has this role (no schema of its own; the site uses no database web hooks), and roles.sql gives it a password,
-- so it is made first. Supabase's webhooks.sql would make it too, with a supabase_functions schema the cloud project does not have.
create role supabase_functions_admin noinherit createrole login noreplication;
