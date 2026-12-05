# Ben client setup

- Fill every `[add ...]` value in `config.ts` with Ben's approved public business details. Do not put credentials or borrower information here.
- Add the approved logo at `public/clients/ben/logo.svg` (the configured path is `/clients/ben/logo.svg`).
- Deploy this same application with `NEXT_PUBLIC_CLIENT=ben` and Ben's own Supabase environment variables. Variable names are listed in `.env.example`; set secret values in the hosting provider, not in this folder.
- Run `npm run check:client`, `npm test`, `npm run lint`, and `npm run build`. Production builds reject incomplete client details.
- Review the landing, application, sign-in, and admin pages with the Ben environment before deployment.
