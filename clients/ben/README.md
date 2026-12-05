# Ben client setup

- Add approved public business details to `config.ts` when available. Leave optional fields blank until then.
- The built-in coin icon is used when `logoPath` is blank. To use a custom logo, add it at `public/clients/ben/logo.svg` and set `logoPath` to `/clients/ben/logo.svg`.
- Deploy this same application with `NEXT_PUBLIC_CLIENT=ben` and Ben's own Supabase environment variables. Variable names are listed in `.env.example`; set secret values in the hosting provider, not in this folder.
- Run `npm run check:client`, `npm test`, `npm run lint`, and `npm run build`. Production builds require the brand names and monthly rate and reject placeholder text.
- Review the landing, application, sign-in, and admin pages with the Ben environment before deployment.
