-- Machine shop roles. Enum values must be committed before they are used,
-- so they live in their own migration.
alter type public.user_role add value if not exists 'incharge';
alter type public.user_role add value if not exists 'operator';
