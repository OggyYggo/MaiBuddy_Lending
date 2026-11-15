# Feature: New Applicant Alerts (See New Applications at a Glance)

Project: MaiBuddy Lending
Status: Draft for developer review. Table, column and component names are assumptions; adapt them to the real code and migrations.
Last updated: 2026-11-15

## 1. Problem

When someone submits the public **Apply** form, nothing on the staff website shows that a new application arrived. Staff only find out by opening **Applications** and scanning the list. New applicants can wait for days without anyone noticing.

## 2. Goal

Staff can tell immediately, from anywhere in the admin area, that there is a new applicant, how many are waiting, and which ones they are. Nothing is "new" once a staff member has opened it.

## 3. What staff will see

| Place | What it shows |
| --- | --- |
| Sidebar, next to **Applications** | A red count badge, for example `3`, of applications nobody has opened yet |
| Applications list | New rows are bold with a **New** chip, sorted to the top, with "Submitted 2 hours ago" |
| Dashboard | A card "New applications: 3" that links to the filtered list, plus the oldest waiting time |
| Live alert | A toast ("New application from Ana Villanueva, ₱20,000, 6 months") with an optional sound, while a staff member is on the site |
| Browser tab title | `(3) MaiBuddy Lending`, so it shows even when the tab is in the background |
| Outside the website (optional) | An email or Telegram message to the owner when an application arrives |
| Overdue-for-review flag | A warning chip when an application has waited longer than a set time (for example 24 hours) |

## 4. Definition of "new"

An application is **new** until the first time any staff member opens its detail page. After that it is no longer new for everyone (simple and shared by all staff).

- Only applications from the public form count by default (`source = 'public'`). Applications entered by staff do not need an alert.
- A staff member can also mark an application as unread again, if they want to come back to it. This is optional.

If you later want "new for me" per staff member, use the optional table in section 5.4.

## 5. Database changes

### 5.1 Columns on `applications`

```sql
alter table applications
  add column if not exists source text not null default 'staff'
    check (source in ('public', 'staff')),
  add column if not exists first_viewed_at timestamptz,
  add column if not exists first_viewed_by uuid references profiles(id);

-- Existing rows must NOT all appear as new after the migration
update applications
set first_viewed_at = coalesce(first_viewed_at, now())
where first_viewed_at is null;

-- Fast count of what is still new
create index if not exists applications_new_idx
  on applications (created_at desc)
  where source = 'public' and first_viewed_at is null;
```

### 5.2 Mark public submissions

Update the `submit_public_application` function so the inserted application has `source = 'public'` and `first_viewed_at = null`.

### 5.3 Count function and marking as seen

```sql
create or replace function new_application_count()
returns integer
language sql
stable
security invoker   -- relies on the existing staff Row Level Security policies
as $$
  select count(*)::int
  from applications
  where source = 'public' and first_viewed_at is null;
$$;

create or replace function mark_application_viewed(p_application_id uuid)
returns void
language plpgsql
security invoker
as $$
begin
  update applications
  set first_viewed_at = now(),
      first_viewed_by = auth.uid()
  where id = p_application_id
    and first_viewed_at is null;
end;
$$;
```

Both functions run as the signed-in staff member, so the existing access policies still apply: only active staff can read applications.

### 5.4 Optional: per-staff unread

If every staff member needs their own "unread" state:

```sql
create table application_views (
  application_id uuid references applications(id) on delete cascade,
  user_id        uuid references profiles(id) on delete cascade,
  viewed_at      timestamptz not null default now(),
  primary key (application_id, user_id)
);
```

New for a staff member = a public application with no row for them in this table. Skip this unless you really need it.

## 6. Live alerts (Supabase Realtime)

### 6.1 Enable it

1. In Supabase, add the `applications` table to the `supabase_realtime` publication (Database, Replication).
2. Confirm staff can `select` applications through Row Level Security. Realtime delivers only rows the signed-in user is allowed to read, so a public visitor never receives anything.

### 6.2 A listener in the admin layout

One client component, mounted once in `app/(admin)/layout.tsx`. This is a sketch; adapt imports to the project's Supabase helpers in `utils/supabase/`.

```tsx
'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'

export function NewApplicationsListener({ initialCount }: { initialCount: number }) {
  const router = useRouter()
  const [count, setCount] = useState(initialCount)

  // Keep the browser tab title in sync
  useEffect(() => {
    const base = 'MaiBuddy Lending'
    document.title = count > 0 ? `(${count}) ${base}` : base
  }, [count])

  useEffect(() => {
    const supabase = createClient()

    const channel = supabase
      .channel('new-applications')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'applications', filter: 'source=eq.public' },
        (payload) => {
          setCount((c) => c + 1)
          // show a toast with the project's existing toast/alert library
          // notify(`New application received (ref ${payload.new.reference})`)
          // optional sound: new Audio('/sounds/new-application.mp3').play().catch(() => {})
          router.refresh() // refresh server-rendered lists and the dashboard card
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'applications' },
        async () => {
          const { data } = await supabase.rpc('new_application_count')
          if (typeof data === 'number') setCount(data)
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [router])

  // Render the badge wherever the sidebar needs it, for example through a small context
  return null
}
```

Notes:

- Browsers often block sound until the user has clicked on the page once. Treat the sound as optional and catch errors, as above.
- Do not show personal details in the toast beyond name and requested amount, because staff may share screens.

### 6.3 Fallback if Realtime drops

Also refresh the count every 60 seconds (a simple timer or SWR) and when the browser tab regains focus, so the badge is right even if the live connection is lost.

### 6.4 Sidebar badge

In the admin layout (a server component), fetch the initial count with `new_application_count()` and pass it to the listener and the sidebar. The sidebar shows the badge only when the count is above 0 and caps the display at `9+`.

Accessibility: give the badge a text label, for example `aria-label="3 new applications"`, and do not rely on color alone.

## 7. Applications list

- Add a query filter for **New**: `source = 'public' and first_viewed_at is null`.
- Default sort: new first, then newest.
- Row style: bold applicant name and a **New** chip for new rows.
- Add a "Waiting" column: time since `created_at` for applications still in review.
- Add a **Needs attention** chip when an application has been in review longer than the limit set in Settings (default suggestion: 24 hours).

## 8. Marking as seen

When a staff member opens `/applications/[id]`, call `mark_application_viewed(id)` once from the server (the page's server code or a server action), only if `first_viewed_at` is null. Write an audit log entry ("viewed first time"), so you can show who opened it and when. After the update, refresh the count.

## 9. Dashboard card

Add a card "New applications" showing:

- the number of new applications (link to the list filtered to New),
- how long the oldest one has waited, for example "oldest waiting 5 hours",
- a count of applications in review over the attention limit.

## 10. Notifications outside the website (recommended)

Staff will not always have the site open. Send a message when a new public application arrives:

1. Create a Supabase **database webhook** (or a trigger that calls an Edge Function) on `INSERT` of `applications` where `source = 'public'`.
2. The Edge Function sends the message to the owner and loan officers through **one** of:
   - Telegram bot (simple and free),
   - email through an email provider,
   - SMS, if you already have a provider.
3. The message includes only: reference number, first name, amount, term and a link to the application. Do not include ID numbers, income details or full address in a message.
4. Keep the recipient list and an on/off switch in **Settings**, and log each send (success or failure).
5. Keep provider keys in server-side environment variables only.

## 11. Security and privacy

- Realtime and the count function use staff-only Row Level Security; a public visitor or a staff account without access receives nothing.
- Do not expose the Supabase secret key to the browser. The public form already uses a server-only key; keep it that way.
- Notifications leave the system (email, Telegram), so keep personal data out of them and describe this in your privacy notice.
- Rate limiting and bot protection on the public form still matter: alerts make a flood of fake applications visible, but they do not stop them. Consider adding a CAPTCHA if spam appears.

## 12. Test cases

| ID | Scenario | Expected result |
| --- | --- | --- |
| N1 | A public application is submitted | Count increases by 1 within a few seconds; toast and badge appear for staff on the site |
| N2 | A staff-entered application is created | Count does not change |
| N3 | Staff opens the new application | `first_viewed_at` and `first_viewed_by` set once; count decreases by 1; row no longer bold |
| N4 | Same application opened again | No change to `first_viewed_at` |
| N5 | Migration is applied to the existing database | No existing application is shown as new |
| N6 | Two staff members online, one opens an application | Badge updates on both screens |
| N7 | Realtime connection is blocked | Count still updates within 60 seconds through the fallback |
| N8 | A visitor or a non-staff account tries to read the count or subscribe | Nothing is returned |
| N9 | Notification sent | Message contains reference, first name, amount, term and link only; failure is logged and does not block the submission |
| N10 | Application waits longer than the limit | "Needs attention" chip and dashboard figure appear |

## 13. Rollout steps

1. Write and apply the migration (section 5) on a copy of the database, then staging, then production. Check N5.
2. Update `submit_public_application` to set `source = 'public'`.
3. Add the count and mark-as-viewed calls to the layout, list and detail pages.
4. Add the Realtime listener, toast and tab title.
5. Add the dashboard card and "Needs attention" setting.
6. Add outside notifications (section 10) last, after the in-site alerts work.
7. Submit a test application from the public form and check each place in section 3.

## 14. Decisions needed from the owner

| Question | Recommended default |
| --- | --- |
| Is "new" shared by all staff, or per staff member? | Shared (opens once, no longer new for anyone) |
| How long before an application is flagged as waiting too long? | 24 hours |
| Which outside channel: Telegram, email or SMS? | Telegram or email |
| Who receives outside notifications? | Owner and active loan officers, editable in Settings |
| Should the sound alert be on by default? | Off, with a toggle per staff member |
