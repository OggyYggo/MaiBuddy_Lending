-- Run after this user has been created in Supabase Auth.
-- This grants the platform owner role; it does not create the Auth account.
insert into public.platform_owners (user_id)
values ('c73ac9a7-8ce6-4ae5-a927-e580725c920f'::uuid)
on conflict (user_id) do nothing;
