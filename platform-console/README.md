# MaiBuddy Platform Console

This is an independent Next.js application and Supabase project. Run it from this directory with `npm install`, then `npm run dev`. Copy `.env.example` to `.env.local` and use credentials from a newly provisioned platform Supabase project only. Apply `supabase/migrations/0001_platform_schema.sql` in that project. Create the owner in Supabase Auth first, then run `supabase/seed.sql` to grant platform access to user `c73ac9a7-8ce6-4ae5-a927-e580725c920f`.

Set `NEXT_PUBLIC_SAMPLE_DATA=true` only for local/demo use. Production data access requires the platform Supabase URL, anon key, and service role key. Generate a 32-byte key for `PLATFORM_SECRET_ENCRYPTION_KEY` (for example `openssl rand -base64 32`). Lender signing keys must be stored encrypted using AES-256-GCM; do not store plaintext keys.

`POST /api/reports` authenticates lender reports with `x-lender-id`, `x-timestamp` (Unix seconds), and `x-signature` (`sha256=<hex>`). The signed bytes are `${timestamp}.${rawBody}`. Report payloads contain monthly aggregate totals only; never include borrower data.
