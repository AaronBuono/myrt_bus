# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is the **Alpine Community Bus** booking portal (alpinecommunitybus.com.au), operated by the Myrtleford Lions Club — a Next.js 16 app that replaces a manual paper-based bus booking process for a 12-seater community bus in the Alpine Shire region of Victoria, Australia. The full product spec is in [PRD.md](PRD.md); launch tasks outside the code are in [docs/LAUNCH.md](docs/LAUNCH.md).

**Deployed stack:** Vercel (hosting + Blob for damage photos) + Neon (serverless Postgres + auth) + Resend (transactional email + delivery webhooks)

---

## Commands

```bash
npm run dev        # Start dev server
npm run build      # Production build (also type-checks)
npm test           # Unit + DB integration tests (Node test runner + in-memory Postgres via PGlite)
npm run db:push    # Apply db/schema.sql to an EMPTY database (reads DATABASE_URL from .env.local)
npm run db:migrate -- db/migrations/001_v2_booking_overhaul.sql   # Apply one migration to an existing database
npm run db:seed    # Load test data (refuses to run on a database with real bookings)
```

There is no linter; `npm run build` type-checks.

**Local work uses the Neon `dev` branch, never `production`.** `.env.local` must point `DATABASE_URL` and `NEON_AUTH_BASE_URL` at `dev` (each Neon branch has its own auth endpoint). Apply migrations to `dev` first.

Tests import app code through [tests/loader.mjs](tests/loader.mjs), which maps `@/…`, stubs `server-only`, and swaps `@/lib/db` for [tests/pglite-db.ts](tests/pglite-db.ts). `tests/` is excluded from `tsconfig.json`.

---

## Architecture

### Route Groups

- `app/(public)/` — No login required: home (`/`), booking wizard (`/book`), self-service manage page (`/manage/[token]`), full conditions (`/conditions`), bus photo gallery (`/photos`), hirer check-in/out (`/qr` → reference, `/trip/[token]`)
- `app/(protected)/` — Login required, gated by [middleware.ts](middleware.ts) and [app/(protected)/layout.tsx](app/(protected)/layout.tsx): `/waw`, `/coordinator`, `/admin`, `/dashboard`
- `app/api/` — API routes: `POST /api/bookings`, `POST /api/staff/bookings`, `GET /api/bookings/lookup`, `POST /api/manage/[token]` (cancel / change dates), `POST /api/webhooks/resend` (delivery status), Neon Auth proxy at `/api/auth/[...path]`
- Auth-related pages (no group): `/login`, `/reset-password`, `/unauthorized`

`/dashboard` is not a real page — it redirects to the role-appropriate destination (`/admin` for `admin`, `/coordinator?section=day` for `waw_staff`, `/coordinator` for the rest).

[middleware.ts](middleware.ts) also 308-redirects any non-canonical host to `CANONICAL_HOST` in production (not previews, not `/api/webhooks/*` or `/api/cron/*`).

The protected role pages are fully built. Each has tab-based navigation driven by `?section=` URL search params — all rendering is server-side, no client state for navigation.

### Auth Flow

[middleware.ts](middleware.ts) uses `neonAuthMiddleware` to redirect unauthenticated requests on protected routes to `/login`. Inside protected pages, [lib/auth.ts](lib/auth.ts) exposes `getUser()`, `requireRole(...roles)`, `canSeePii(user)` (`PII_ROLES`: admin, lions_staff — licence numbers and addresses) and `canUseCounter(user)` (`COUNTER_ROLES`: admin, waw_staff — record pickup/return). The Neon Auth proxy forwards the browser's `Origin`, so every production domain must be in Neon Auth's trusted domains. Roles are stored in the `users` table; `neon_auth_user_id` holds the Neon Auth user id (`neon_auth.users_sync` isn't read). `getAuthState()` / `requireUser()` send a signed-in account with no staff record to `/unauthorized`, not `/login`.

**Staff invites:** an admin invites name + email + role (StaffSection → `inviteStaffAction`), which creates a `staff_invites` row (token SHA-256, 48h expiry) and emails `/login?mode=signup&invite=<token>`. The token only pre-fills the form; access is granted in `getUserByAuthId` when a **verified** email matches an open invite: one statement creates the `users` row with the invited role and marks the invite used. No invite → no access. Neon Auth verifies email with a one-time code (`emailOtp`), which `NeonAuthLogin` asks for after sign-up, or after sign-in with an unverified email.

Role → page access:
- `admin` → `/admin` — full access: bookings (with cancel), pricing, conditions, orgs, staff management, settings, bank details
- `lions_staff` → `/coordinator` — read-only: day view, dashboard, bookings (sees licence numbers + addresses)
- `bus_coordinator` → `/coordinator` — read-only: day view, dashboard, bookings (no licence numbers / addresses)
- `waw_staff` → `/coordinator` (lands on the day view) — records pickups and returns; no licence numbers / addresses

Permission boundaries:
- All write operations except pickup/return (cancel/change/resend booking, pricing, conditions, orgs/staff/settings/bank) require `admin`
- Pickup/return (`app/actions/counter.ts`) require a `COUNTER_ROLES` role
- `/waw` (bank/payment details page) is `admin`-only
- Only `admin` can add, edit, or deactivate staff and assign roles

Public bookers have **no accounts**. Their reference (`ACB-` + 6 chars from an alphabet without 0/O/1/I/L, see [lib/reference.ts](lib/reference.ts); legacy rows use `BK-YYYY-NNN`) identifies the booking to staff, and a private manage link lets them change or cancel it. The link holds a 32-byte random token; only its SHA-256 is stored (`bookings.manage_token_hash`). It's cleared on cancel/pickup and replaced on date change or admin resend.

### Database Layer

[lib/db.ts](lib/db.ts) exports a `sql` tagged-template function using Neon's serverless driver. All DB access goes through this. Query helpers are grouped in [lib/queries/](lib/queries/):
- `booking.ts` — booking lifecycle shared by public and admin code: create, manage-link lookup, cancel, change dates, rotate token, email data, unavailable dates
- `admin.ts` — staff-facing reads and writes (bookings list/detail, day view, pickup/return, audit + email logs, pricing, conditions, settings, bank, organisations, users)
- `home.ts` — homepage data (pricing zones, active bank + opening hours, contact email)
- `keys.ts` — bus keys: who holds each one, history, add/edit, correcting a booking's key (types and `keyDay()` in [lib/keys.ts](lib/keys.ts))
- `bus.ts` — the bus details row and block-outs (reasons/types for client code are in [lib/bus.ts](lib/bus.ts))

The full schema is in [db/schema.sql](db/schema.sql) (fresh installs); existing databases get [db/migrations/](db/migrations/) applied in order. Test data: [db/seed.sql](db/seed.sql). Key design points:
- Pricing rates are **snapshotted into each booking row** at confirmation time — existing bookings are never affected by rate changes.
- `conditions_of_use` is versioned; the `is_current` partial unique index enforces a single active version. Bookings store `conditions_version_id` + `conditions_accepted_at` (this replaces the paper signature).
- `bank_records` similarly has a partial unique index for the single active bank. `opening_hours.day_of_week`: 0 = Monday … 6 = Sunday.
- Booking status lifecycle: `confirmed → picked_up → returned` (or `cancelled`). Only `confirmed` and `picked_up` block the calendar.
- **Times:** `pickup_at` / `return_at` (timestamptz, UTC) are the source of truth; `start_date`/`end_date`/`pickup_time`/`dropoff_time` are Melbourne-local copies. Convert with `melbourneToUtc()` and display with the helpers in [lib/time.ts](lib/time.ts), which always use `Australia/Melbourne`.
- **Double-booking prevention** is in the database: the `bookings_no_overlap` exclusion constraint (btree_gist, `tstzrange(pickup_at, return_at, '[)')`, active statuses only). It's `DEFERRABLE` so a date change can cancel + re-insert in one statement. Catch it with `isOverlapViolation()` (SQLSTATE 23P01).
- **Bus block-outs** (`bus_blockouts`, migration 005): whole Melbourne days the bus is off the road (reason `maintenance`/`tyres`/`repair`/`other`). Two triggers keep bookings and block-outs apart, both raising 23P01 so `isOverlapViolation()` covers them: a booking that moves onto a blocked day fails, and a block-out over an active booking fails (cancel or move the booking first). They share an advisory lock. `getUnavailableDates()` includes block-out days. `bus_details` is a single row (id = 1) with make/model/rego and the last service and tyre change; the PRD's `assets` / `maintenance_logs` tables are unused.
- **Date changes** cancel the old row (reason "Dates changed; replaced by …") and insert a replacement with `replaces_booking_id`, a new reference and a new token, so staff can recognise an old confirmation.
- `audit_log` records every booking status change and admin edit (`logAudit()` in [lib/audit.ts](lib/audit.ts), or an audit CTE inside the booking statement). `email_log` records every send; the Resend webhook updates its status.
- **Hire windows and key collection** ([lib/hours.ts](lib/hours.ts) `hireWindowError`, `keyCollection`; AJ 21 Dec): pick-up and drop-off any day, both within `system_settings.return_earliest`–`return_latest` (the bus window; the key goes back through the key slot). Hirers get one key from WAW: at the pick-up time when WAW is open then, otherwise at the last WAW opening before it (same day for an evening pick-up, else up to `KEY_LOOKBACK_DAYS` back). Online bookings and hirer date changes pass `nowInMelbourne()` and are refused when that opening has already closed; staff bookings don't (they hand the key over themselves). For these the hirer must choose a key pick-up time (`KeyPickupPicker`, day dropdown then time dropdown, `keyPickupOptions`: every 30 min from opening to half an hour before closing, on WAW's last `KEY_PICKUP_DAYS` = 2 openings), checked by `checkKeyPickup()` (required online and on the manage page, optional for WAW/admin, skipped for paper) and stored in `bookings.key_pickup_at` (migration 011). The finish screen, confirmation email, staff notice, PDF (`keyText`), booking detail and Today show it. Victorian public holidays ([lib/holidays.ts](lib/holidays.ts), listed to 2028; add later years) count as WAW closed. Checked in the wizard, `submitBooking` and the manage route; admin date changes may override; paper bookings skip it.
- **No smartphone** (`bookings.no_smartphone`, migration 006): staff (WAW or admin) tick it in the staff wizard, or toggle it in booking detail while `confirmed`; the public route can't set it. `applyNoSmartphoneTransitions()` ([lib/queries/no-smartphone.ts](lib/queries/no-smartphone.ts)) moves these bookings `confirmed → picked_up` once `pickup_at` passes and `picked_up → returned` once `return_at` passes, setting `auto_picked_up_at` / `auto_returned_at` and auditing as "Automatic (no smartphone)". It runs at the top of the `/admin`, `/coordinator` and `/waw` pages (no cron), so stored statuses lag until a staff page loads. Key-handover columns stay empty; `recordPickup` also accepts an auto-picked-up booking with no `keys_collected_at`.
- **WAW holds** (`bookings.details_pending`, migration 013; AJ 23 Dec): WAW can book with only dates, contact name and mobile (`parseStaffBooking()`: complete = ordinary booking, gaps = `pending`; `waw` source only). The form shows every field straight away, marked optional except name, mobile and times, with the trip card above the driver (AJ 23 Dec). Missing text is "", destination and zone name are `TO_BE_CONFIRMED`, `amount_due` is a placeholder 0 (check `isAmountUnknown()` before showing it), and no conditions are recorded. "Fill in the rest" (`section=details`, `CompleteDetailsSection`, `POST /api/staff/bookings/[id]/details`, [lib/queries/details.ts](lib/queries/details.ts)) requires everything a staff booking needs, sets the price and conditions, and emails the hirer. Until then `recordPickup` refuses the key, a CHECK constraint blocks `picked_up`, `markPaid` refuses, and the no-smartphone sweep skips it. The licence number and addresses are never sent to that form: blank keeps what's on file.
- **Paid tick** ([lib/payment.ts](lib/payment.ts)): `paid_at` / `payment_method` / `paid_recorded_by_user_id`. A hirer who pays at pickup (`isPayable()`: Cat A or B, not invoiced, amount > 0) can't be picked up until paid: the pickup form's Paid tick sets it, or an admin marks it paid early on the booking detail (`markPaid`, undo with `clearPaid`). Cat C and invoiced orgs get the key unpaid. Dashboard revenue sums `amount_due` by Melbourne month of `paid_at`.
- **Organisation invoices** (migration 015, AJ 25 Dec: "Portal drafts, you send"; [lib/queries/invoices.ts](lib/queries/invoices.ts), [app/actions/invoices.ts](app/actions/invoices.ts), Invoices tab `section=invoices`, admin only). `syncInvoiceDrafts()` keeps one draft per invoiced organisation holding every unpaid, unbilled hire that ended before this month (quarter for quarterly ones), late entries included. It runs when the tab opens and daily from Vercel Cron (`vercel.json` → `/api/cron/invoices`), and staff are emailed once per new draft; an organisation is only ever emailed by an admin pressing Send. `bookings.invoice_id` is the draft or live invoice a hire is on, so it can't be billed twice. A draft shows live booking data; `finaliseInvoice()` numbers it (`INV-0001`), sets the dates and freezes the lines in one statement, and refuses if the count or total isn't what the admin saw. The emailed PDF is stored in `invoices.pdf`. Marking an invoice paid marks its hires paid; a booking on a sent invoice can't be paid, moved or cancelled on its own. Cancelling an unpaid invoice (`cancelled_at`; the number isn't reused) puts its hires on a new draft. `missingInvoiceSettings()` blocks sending until the club's details are filled in and GST registration is answered No: the PDF says "Invoice", never "Tax invoice".
- `purpose` and `passenger_count` are no longer collected; the columns stay for historic rows.
- `booking_drivers.position`: 0 = main driver, 1–3 additional drivers. Join with `d.position = 0` when you want one row per booking.
- **Hirer pick-up / drop-off** (migrations 007, 009; called check-in/check-out in code: `check_in`/`check_out`, but every screen and email says **pick up / drop off**, AJ 13 Dec) ([lib/queries/trip.ts](lib/queries/trip.ts)): recording the key handover emails a trip link (`trip_links`, hashed, several per booking; skipped for `no_smartphone`). The QR sticker page `/qr` turns a reference into a new link, only for a `picked_up`/`returned` booking from 3h before pickup to 2 days after return (rate-limited). Each check (`trip_checks`, one per kind) needs an odometer reading and six photos (`trip_photos`: front/back/left/right/dash/cabin, uploaded one per request via `/api/trip/[token]/photo`). Check-in writes `odometer_out`; check-out writes `odometer_in`/fuel/clean and moves `picked_up` → `returned`; `km_used` is a generated column. Damage at either step emails the booking-notices address with the photos (`notifyDamage`). Photos (and the staff return form's damage photo, kind `staff_return`) are stored as BYTEA and served only to signed-in staff by `/api/staff/trip-photo/[id]`, never public Blob. `purgeOldTripPhotos()` deletes check photos 90 days after return unless damage was reported; it runs after each check. After the pick-up check the hirer is emailed a fresh link for the drop-off (`sendDropOffLinkFor`). WAW's key handover ("Keys handed over"), the hirer's pick-up ("Picked up", `hirer_picked_up`), an automatic pick-up, and every drop-off (hirer, staff form, keys-back tick, or automatic) sends a short notice to the booking-notices address (`notifyPickedUp` / `notifyDroppedOff`, no PDF); the no-smartphone sweep runs through `runNoSmartphoneSweep()` in [lib/notifications.ts](lib/notifications.ts) for that.
- **Keys back** (no migration: `bookings.keys_returned_at` + `returned_by_user_id`): WAW or an admin ticks it on the Today view or booking detail (`markKeysBack`, `keysBackAction`). Optional. On a booking still `picked_up` it also moves it to `returned`. Dropped-off bookings without the tick stay on the Today drop-off list for 7 days. `getDayView` returns `prev_keys_*` for the hire before each booking when its keys weren't ticked; `PickupForm` then shows a pop-up ("Mark keys back and continue") before the handover. While that hire's return time hasn't passed (`prev_keys_still_out`) the pop-up only says the other key is out, and `markKeysBack(..., { onlyIfEnded: true })` refuses the tick, so an early handover can't end a hire that's still on the road.
- **Bus keys as assets** (`bus_keys`, migration 012, AJ 23 Dec): one row per physical key (starts with Key 1 and Key 2; admins add, rename, retire). `bookings.key_id` is the key handed over, NULL = not recorded. A key is out from `keys_collected_at` to `keys_returned_at`, so a dropped-off hire still holds its key until the tick, and so does a booking cancelled after handover (`markKeysBack` ticks the key and leaves it cancelled). `bus_keys.kept_with` (migration 014) names who has a key that isn't at WAW, e.g. "Lions Club" (NULL = at WAW): `isAtWaw()` keys only are offered at handover and count towards the booking limit. `bookings_key_out_once` stops a key being out twice; it raises 23P01 but `isOverlapViolation()` excludes it, use `isKeyConflict()`. `PickupForm` requires a choice of key or "Not sure, or no tag", nothing pre-selected; that choice is the handover record (no separate "Key handed over" tick, AJ 23 Dec) and is locked until a hirer who owes money is ticked paid; keys on a live hire are disabled, and choosing one whose hire has ended ticks it back first. The previous-hire pop-up is skipped when the key list already covers it, and has "Not back yet, continue" so WAW never have to tick back a key they don't have. Admins correct a key on the booking detail (`setBookingKey`; two hires out swap). The Assets tab (`AssetsSection`, `section=assets` on `/admin` and `/coordinator`) shows who has what. `MonthCalendar` colours key-collection days teal (split with amber when the bus is also booked), using `keyDay()`.
- **Enough keys for the hire** ([lib/key-supply.ts](lib/key-supply.ts), AJ 23 Dec): a hire needs a key from its key pick-up (`keySpan()`; the opening time of the key day when none was chosen) until WAW can reissue it (`keyFreeAgain()`: 30 min after a drop-off in opening hours, else WAW's next opening, so weekends and public holidays tie keys up). If more keys would be out at once than WAW has in `bus_keys` (active, `kept_with` NULL), `keyShortage()` gives the reason, and a drop-off or pick-up time that would work. Online bookings and hirer date changes are refused (409 `key_shortage`); staff bookings and admin date changes are warned and can go ahead (`keyShortageOk`). Step 1 refuses dates where no time would work (`datesHaveKey`), and `KeyPickupPicker` only offers hirers times with a key free. `getKeySupply(excludeId)` feeds the forms and checks (no booking details, it goes to public pages); the Assets tab lists upcoming clashes (`keyShortages()`). No keys at WAW = no check. It's checked just before the insert, not by a constraint, so two bookings in the same instant could both pass; Assets would show it.
- **Early key collection:** `recordPickup` has no date check. Today (`DaySection`) lists "Getting the key early": confirmed hires starting in the next 7 days (`is_key_ahead`) once their key day (the chosen `key_pickup_at`, else `keyCollection`) has come, or the day before any pick-up. `getKeysOut()` lists hires holding a key; with as many out as there are keys in use, `PickupForm` warns (doesn't block). The hirer's trip page and `submitTripCheck` stay closed until 3 hours before `pickup_at` (`checksOpenAt`), so a key collected early can't start a pick-up while the previous hirer has the bus.
- `bookings.source` is `online`, `waw` (WAW staff on a hirer's behalf), `paper` (an admin copying an old paper booking in) or `admin` (an admin taking a booking directly). For every non-online source `on_behalf = TRUE` and `created_by_user_id` = the staff member (migration 004 added `paper`/`admin`). Booking requires a current conditions version; with none, `/book` and the API refuse.

**Transactions:** Neon's HTTP driver runs every query in its own transaction, so `sql\`BEGIN\`` / `sql\`COMMIT\`` across separate calls is **not** atomic. Put related writes in one statement with data-modifying CTEs (see `createBooking`, `modifyBookingDates`, `updateZoneRate`), or use `getDb().transaction([...])`.

### Booking API

`POST /api/bookings` — rate-limited, validates with the shared zod schema ([lib/validation/booking.ts](lib/validation/booking.ts), also used by the wizard), rejects a stale conditions version (409 `conditions_changed`), looks up the org, snapshots pricing, and inserts `bookings` + `booking_drivers` + `audit_log` in one statement (retrying on reference collision). An overlap returns 409 `unavailable`. The confirmation email is sent in `after()`.

`POST /api/staff/bookings` — staff (`COUNTER_ROLES`) booking on a hirer's behalf (same wizard with `staffSource`): WAW staff from `/coordinator?section=book` (source always `waw`), admins from `/admin?section=book&kind=paper|admin` (the body's `source` must be `paper` or `admin`). Paper bookings skip the opening-hours check (server and wizard); the overlap constraint still applies. Paper bookings also use `paperBookingSchema`: only contact name, dates, zone and destination are required (old forms lack details, AJ 17 Dec); blanks are stored as "" (phone, licence number, addresses) or NULL (`contact_address`, `licence_state`, `licence_expiry`, migration 009), a blank driver name means the contact, and any phone is accepted (landlines kept as written). No `BOOKINGS_OPEN` gate or IP rate limit; a blank hirer email falls back to the staff member's email. Both booking routes share `submitBooking()` in [lib/booking-submit.ts](lib/booking-submit.ts).

`POST /api/manage/[token]` — `{action: "cancel"}` or `{action: "modify", startDate, endDate, pickupTime, returnTime}`. Blocked after pickup time and within `system_settings.self_cancel_cutoff_hours` (0 = no cutoff). Cancellations and date changes email the customer and send a staff notice (see Email).

Rate limiting ([lib/rate-limit.ts](lib/rate-limit.ts)) is a fixed-window counter in the `rate_limits` table, keyed by a hash of the client IP; it fails open.

`POST /api/contact` — the public contact form (`/contact`, [lib/validation/contact.ts](lib/validation/contact.ts)): rate-limited 5 per hour per IP, honeypot field `website`, emails the help address (`sendContactMessage`, kind `contact_form`) with Reply-To = the sender. The site and hirer emails link to `/contact` (`CONTACT_PATH` / `CONTACT_URL`) instead of showing the help address (AJ, 18 Dec); only the privacy page still shows the address.

`GET /api/bookings/lookup?code=<customer code>` — used by the booking wizard to check a customer code (returns the organisation `name`, `code`, `category` and `isInvoicedOrg`; 404 if unknown).

### Admin Portal

Admin mutations live in [app/actions/admin.ts](app/actions/admin.ts) and counter (pickup/return) mutations in [app/actions/counter.ts](app/actions/counter.ts), as Next.js Server Actions — they call `requireRole()` internally, then the relevant query, then `logAudit()` and `revalidatePath`.

**`/admin`** (`admin`) — 7 main tabs (Dashboard, Today, Bookings, New booking, Invoices, Assets, Settings). Two have a second row of sub-tabs: Assets (Keys `assets`, Bus `bus`; admin only, `/coordinator` shows just the keys) and Settings (General `settings`, Opening hours `hours`, Bank `bank`, Pricing, Conditions, Organisations, Staff); each sub-tab keeps its own `?section=` key, and `AdminNav` highlights the main tab for all of them (`ASSETS_TABS`, `SETTINGS_TABS`, `subTabsFor()`). Each tab is a server component under [app/(protected)/admin/sections/](app/(protected)/admin/sections/):
- `DaySection` (`section=day`, "Today") — mobile-first counter view for a Melbourne date (`&date=`): pickups, returns, overdue, and cancelled bookings greyed out. "Hand over keys" (`PickupForm`, with the previous-hire keys pop-up) and "Keys are back from the key slot" (`KeysBackBtn`) are client components. The old staff drop-off form (`ReturnForm`: odometer, fuel, cleaning, damage photo) is admin-only (`adminTools`, `recordReturnAction` requires `admin`): WAW never see the bus (AJ, 17 Dec)
- `DashboardSection` — stat cards, emails that bounced/failed, recent bookings
- `NewBookingSection` (`section=book`) — the booking wizard for staff; admins choose "Paper booking" or "Taking a booking now" (`&kind=`)
- `BookingsSection` — filterable table with cancel; rows are clickable; filter state lives in URL params so the filter form uses `method="GET"` with a hidden `name="section"` input to preserve the tab
- `PricingSection` — per-zone rate, one form per zone
- `ConditionsSection` — publish new version (textarea → server action), collapsible version history via `<details>`
- `OrgsSection` — address book CRUD; edit/create state uses `?editId=` / `?create=1` URL params so the form and table coexist on the same server-rendered page
- `StaffSection` — same URL-param pattern as orgs; toggle active uses a plain form POST; role options: `admin`, `lions_staff`, `bus_coordinator`, `waw_staff`
- `BusSection` (`section=bus`, Assets → Bus) — block out the bus for a date range (edit via `&editId=`), past block-outs, and the bus details form. Mutations in [app/actions/bus.ts](app/actions/bus.ts). Block-outs also show on the Today tab and its month calendar
- `SettingsSection` (`part`: `general` | `hours` | `bank`) — one of: org settings, per-day opening hours (one form per row), bank details

The booking detail (`BookingsSection` → `BookingDetailSection`) takes a `viewer` ({ canManage, showPii, basePath }). Admins get cancel, change dates (`&modify=1`), and resend confirmation (which issues a new manage link); everyone sees the audit history and email log.

**`/coordinator`** (`lions_staff`, `bus_coordinator`, `waw_staff`) — Today + Assets + Dashboard + Bookings tabs; reuses the admin section components with a restricted `viewer`.

**`/waw`** (`admin`) — Single page (no tabs): payment/bank details, currently-in-use indicator, upcoming confirmed bookings awaiting payment. Admin-only.

**Shared admin components** in [components/admin/](components/admin/):
- `AdminNav.tsx` — tab link list; receives current section as prop, no client JS
- `StatusBadge.tsx` — maps booking status strings to coloured badge classes
- `CancelBookingBtn.tsx` — client component; uses `useTransition` + `window.confirm`
- `ResendConfirmationBtn.tsx`, `ModifyDatesForm.tsx`, `PickupForm.tsx`, `ReturnForm.tsx` — client components using `useActionState`
- `ClickableRow.tsx` — client component; wraps a `<tr>` with router navigation on click, skipping clicks on buttons/links/forms

Every non-production deployment (`IS_TEST_SITE` in [lib/site.ts](lib/site.ts), i.e. `VERCEL_ENV !== "production"`, including local dev) shows a red "TEST SITE" banner on every page and is `noindex` (robots meta in `app/layout.tsx` + `X-Robots-Tag` from `next.config.ts`).

**Neon null parameter gotcha:** when filtering with optional parameters in tagged-template SQL, always cast nullable params explicitly (e.g. `${value ?? null}::text`) — bare `null` causes a "could not determine data type" error because PostgreSQL can't infer the type of an untyped `$N` parameter.

### Booking Wizard Components

The multi-step booking form is in [components/booking/](components/booking/):
- `BookingWizard.tsx` — top-level client component, owns step state and collected form data
- `Step1Dates.tsx` — `DateRangePicker` (also used by the manage page) + zone choice
- `Step2Details.tsx` — contact, driver (licence state, "I am the driver" copies name, mobile and address and keeps them in step while ticked; the address stays editable with a hint to check it against the licence (Lions ask), autofill off), trip, conditions checkbox; validates with the shared zod schema and shows per-field errors
- `Step3Confirmed.tsx` — confirmation screen shown after successful `POST /api/bookings`
- Dropdowns: real `<select>`s, no component library. Add class `select-menu` inside `.wiz` for the styled look (`app/globals.css`): CSS `appearance: base-select` styles the open list in Chrome/Edge 135+ and Safari 27+, others open their own list. Used by every hirer dropdown; staff pages still use plain selects
- `Calendar.tsx` — month grid + date helpers. `toISO()` uses **local** date parts (UTC would shift Melbourne mornings back a day)

### Booking Categories

Category comes from a **customer code** (migration 008, [lib/category.ts](lib/category.ts)), not the organisation name. Each zone has two rates, `pricing_zones.rate_a` / `rate_b` (`rate_per_day` there is unused, kept for old code during deploy). Migration 010 (AJ, 18 Dec) retired Melbourne, Melbourne Outer and Far Destinations (`is_active = FALSE`, kept for old bookings' `zone_id`) in favour of one "Melbourne and beyond" zone ($150 A / $175 B); every zone query filters `WHERE is_active`:
- **Cat A** — community rate: only when the booker enters a customer code for a Cat A organisation
- **Cat B** — standard rate: everyone else, including individuals and anyone with no code
- **Cat C** — no charge: a customer code for a Cat C organisation (Lions, RSL, Legacy)

`organisations.customer_code` is unique case-insensitively (`UPPER(customer_code)` index); Cat A and Cat C organisations must have one (enforced in `upsertOrgAction`). The wizard's Customer code field calls `GET /api/bookings/lookup?code=` (rate-limited 20 per 10 min) to fill in and lock the organisation name; `submitBooking()` looks the code up again with `lookupCustomerCode()` and refuses an unknown code (400, field `customerCode`). With a code, the booking takes the organisation's own name, `organisation_id`, category and invoiced flag, and snapshots `bookings.customer_code` and the matching rate in `rate_per_day` (0 for Cat C). Typing an organisation name without a code is just text: Cat B. Hirer emails and the PDF show the rate ("Community rate (customer code X)", `rateText()`); staff notices and booking detail show `CATEGORY_LABELS`. `isPayable()` is now any non-Cat C booking that isn't invoiced.

### Email

[lib/email.ts](lib/email.ts) wraps Resend with a branded layout, HTML escaping (`esc()` — always escape user input) and a plain-text part. `sendEmail()` records every send in `email_log`; [lib/notifications.ts](lib/notifications.ts) loads booking data and sends confirmations/cancellations. Send them inside `after()` from `next/server` — an unawaited promise can be frozen when a Vercel function returns. `EMAIL_FROM` controls the from address. Only production (`VERCEL_ENV=production`) emails real recipients: elsewhere `routeEmail()` sends to `EMAIL_TEST_TO` (or nothing). The help address (Reply-To, and shown in emails and on the site) is Settings → "Hirer contact & reply email" (`system_settings.email_reply_to`), else `HELP_EMAIL` (`helpAddress()`), since bookings@ has no inbox. The confirmation email is kept short (pickup essentials + manage link); every form detail and the agreed conditions go in an attached PDF ([lib/booking-pdf.ts](lib/booking-pdf.ts), pdf-lib, standard fonts so non-Latin-1 characters print as "?"; licence numbers masked). Preview both with `node --import ./tests/register.mjs tests/email-preview.ts out.html`. Staff notices (`notifyStaff()` → `renderStaffNotice()`, kind `staff_notice`) carry the same booking PDF (made once per notice, headed "CANCELLED" for cancellations) and go to Settings → "Booking notices to" (`admin_notify_email`, else every active admin) for: new bookings (all sources), date changes (hirer, or admin when the hirer is emailed), cancellations, and a hirer confirmation that bounces/fails (from the Resend webhook via `recordEmailStatus()`, once per email).

### Environment Variables

Copy [`.env.local.example`](.env.local.example) to `.env.local`:
- `DATABASE_URL` — Neon connection string (use a staging branch locally)
- `NEON_AUTH_BASE_URL` — Neon Auth endpoint
- `NEXT_PUBLIC_APP_URL` — public origin for links in emails; `CANONICAL_HOST` — production host to redirect to
- `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET` — Resend; `HELP_EMAIL` — fallback help/Reply-To address when the Settings one is blank
- `BLOB_READ_WRITE_TOKEN` — Vercel Blob (damage photos)
- `CRON_SECRET` — optional: when set, `/api/cron/*` requires it (Vercel sends it)
- `NEON_FETCH_ENDPOINT` — optional, local dev only: point the Neon driver at a local Neon HTTP proxy

### Branding

Site name "Alpine Community Bus" and URLs live in [lib/site.ts](lib/site.ts). Favicon/app icons (`app/favicon.ico`, `app/apple-icon.png`, `public/android-chrome-*`, `public/favicon-*`) are the Lions logo, as is `public/logo-lions.png`. The Alpine Shire logo is not used anywhere.

**Public site redesign (direction "D", AJ approved 13 Dec 2026), rolled out page by page with AJ's OK at each step.** Done: header, footer, home page, booking form (`.wiz` on the BookingWizard root, public and staff; `.wiz-cal` on DateRangePicker), manage, QR and trip pages (also `.site wiz`), and the legal pages (`.site .legal-*` overrides). Styles are the "Public site, direction D" block at the end of [app/globals.css](app/globals.css): `.site` (set in `app/(public)/layout.tsx`) holds the `--d-*` colour roles (cream `#F7F2E8` ground, Lions navy `#002868`, gold `#E8B400`), rounded white cards (14px / 22px radius), `d-btn`, `d-wrap`, `d-link`; the home page uses `home-*` classes. Fonts: **Source Serif 4** headings (`var(--font-serif)`) and **Libre Franklin** text (`var(--font-franklin)`). Never use a font with a slashed zero (AJ rejected Atkinson Hyperlegible for it). No phone numbers and no em or spaced en dashes in copy (hours read "Mon to Fri, 9:00 am to 5:00 pm", `hoursLines()`). No entrance animations; press feedback only (the home photo fade is the one exception). Bus photos are listed in [lib/photos.ts](lib/photos.ts): `HERO_PHOTOS` (home page, a wide and a phone crop each, changing every 4 seconds with a pause button, held still for reduced motion, linking to the gallery; AJ 23 Dec) and `GALLERY` (`/photos`, "Bus photos" in the header). The home page "Where to go" boxes (get the key, bus, drop off the key) take their photos from `PLACE_PHOTOS` there (5:4 crops in `public/places`; `PlacePhoto`); the bus box changes through three. Both sets share `useRotation`. Conditions are linked from the footer and the home page, not the header. Staff login is in the footer. Hirer emails (confirmation, date change, cancellation, trip link) use the same look: cream ground, white rounded card, Georgia headings as the email-safe serif, navy buttons, help line in the footer; the booking PDF has a white header with a gold rule. Staff pages, staff notices and the staff invite email still use the older look and DM Sans (`var(--font-dm-sans)`).

Tailwind color tokens (defined in [tailwind.config.ts](tailwind.config.ts)):
- `brand-blue` `#002868`, `brand-amber` `#C97B0A`, `brand-gold` `#FFD700`, `brand-green` `#1B4332`, `brand-cream` `#F5F0E8`

Large text throughout — minimum 14px body, 19px+ headings — the target audience includes elderly, non-tech-confident users.
