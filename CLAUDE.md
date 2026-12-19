# CLAUDE.md

Guidance for working in this repository.

## Product

A personal finance expense tracker. Users manually log expenses with custom
categories, view filtered lists (by category / user / history), create shared
groups (e.g. flatmates tracking household expenses), and see spending stats for
today / week / month / year. Later phases add voice entry (speech-to-text + LLM
parsing into amount/category/group, producing pending entries with an
approve/reject workflow and a 30-day trash bin) and a React Native mobile app
with SMS/email payment auto-detection.

## Architecture

- **Monorepo**: Turborepo + pnpm workspaces. **pnpm only** — do not use npm or
  yarn (the repo pins `packageManager` and relies on `workspace:*` protocol).
- **Backend**: Supabase — Postgres, Supabase Auth, Edge Functions (LLM parsing
  and scheduled cleanup), and Realtime (group sync). **There is no custom API
  server.** Clients talk to Supabase directly.
- **Authorization is Postgres Row-Level Security (RLS).** RLS is the security
  layer — every table that holds user data must have RLS policies. Never rely on
  client-side checks for authorization; assume the client is untrusted.
- **Web client**: Next.js (App Router) as an installable PWA.

## Repository layout

```
apps/
  web/              Next.js App Router web app (PWA). src/ dir, @/* alias.
packages/
  shared/           @expense-tracker/shared — shared TS types/utils.
                    Source-only (no build step); consumed via
                    Next transpilePackages. Web and (later) mobile import it.
                    Generated DB types live in src/database.types.ts and are
                    re-exported from the barrel (src/index.ts).
supabase/           Supabase project — migrations & Edge Functions (later phases).
```

## Phase plan

1. **Phase 1 (current)**: Next.js web PWA. Manual expense logging, custom
   categories, filtered lists, shared groups, stats.
2. **Phase 2**: Voice entry — speech-to-text + LLM parsing (Supabase Edge
   Function) creating pending entries; approve/reject workflow; 30-day trash bin
   (scheduled cleanup Edge Function).
3. **Phase 3**: `apps/mobile` (React Native) sharing `packages/shared`;
   SMS/email payment auto-detection.

## Conventions

- **TypeScript strict mode** everywhere (`strict: true`). No `any` escape
  hatches without justification.
- **Money is stored as integer minor units** (paise for INR, cents for USD —
  the smallest unit of each currency) — never floats. All arithmetic is done on
  these integers for exactness. Every expense also carries an ISO 4217
  `currency` code, snapshotted at entry time. Convert and format to the display
  currency (₹, $, €, …) only at the display edge.
- **pnpm only.** Install with `pnpm install`; run tasks through Turbo
  (`pnpm build`, `pnpm dev`, `pnpm lint`).
- Cross-client code goes in `packages/shared`, not duplicated per app.
- **Auth uses @supabase/ssr with the getAll/setAll cookie pattern** — never the
  deprecated get/set/remove methods or the old auth-helpers package.
- **Never hand-edit `packages/shared/src/database.types.ts`** — it is generated.
  Regenerate after any schema change with:
  `pnpm supabase gen types typescript --linked > packages/shared/src/database.types.ts`

## Working style (important)

- **Every tap acknowledges itself at once.** Switches and filters flip
  optimistically (`useOptimistic` + `useTransition`, pulse/`aria-busy`
  while pending, revert + inline error on failure — see
  `SimplifyDebtsToggle`, `EditPolicyToggle`, `ExpenseFilters`); buttons
  disable with a verb label ("Saving…") for the whole request including
  the refresh; navigation gets a `loading.tsx` skeleton and an instant
  active tab. A control that looks idle while its request is in flight
  reads as a bug (feedback 2026-09-09).

- **Build one step at a time.** Implement a single, well-scoped piece, verify it
  builds/typechecks, then stop and summarize. Do NOT chain ahead into multiple
  features in one session. The developer reviews and commits each step himself.
- **Do not commit** unless explicitly asked — the developer commits manually
  after review.
- **Surface deviations and decisions explicitly** in your summary, with
  reasoning — don't silently pick and move on. If a spec detail would introduce
  a security hole or a framework mismatch, flag it and propose the fix rather
  than implementing the flawed version silently.
- Prefer verifying against installed package types over memory when an API may
  have changed.

## Environment notes

- **pnpm is pinned to 9.15.9** (recorded in `packageManager`). Do NOT upgrade to
  pnpm 11.x — it crashes under this machine's Node 20.19.5 via corepack. Ignore
  the "update available" banner.
- No Docker and no local psql on the dev machine. This means: no local Supabase
  stack, no `supabase db diff`, no direct psql. Remote CLI access works
  (`--linked` commands). **Ad-hoc SQL against the linked project:**
  `pnpm supabase db query --linked "<sql>"` (runs as postgres, RLS bypassed).
  To test RLS/triggers without leaving data behind, send one multi-statement
  string: `begin; set local role authenticated; set local request.jwt.claims
  to '{"sub":"<uuid>","role":"authenticated"}'; ...; set constraints all
  immediate; rollback;` — errors surface in the CLI output, nothing persists.
  Migrations should still end with a self-check DO block.
- Supabase project: linked, ap-south-1 (Mumbai). `config.toml` exposes only
  `public` + `graphql_public` to the API; the `private` schema is not exposed.
- **Default privileges grant ALL** (incl. UPDATE, TRUNCATE, TRIGGER, REFERENCES)
  on every new `public` table to `anon` AND `authenticated` — Supabase's
  project-level `ALTER DEFAULT PRIVILEGES`. Migration 001's assumption that
  grants must be explicit was wrong. **Every new table must
  `revoke all ... from public, anon, authenticated` before granting.**
  Migration 005 tightened the five migration-001 tables to exactly 001's
  intended grants.

## Current state (what exists)

Done and on `main`:
- Monorepo skeleton (Turborepo + pnpm; apps/web Next.js App Router + TS +
  Tailwind; packages/shared source-only TS package).
- Supabase project created + linked; CLI installed as a pinned root devDep
  (invoke as `pnpm supabase ...`).
- **Migration 001** applied — full Phase 1 schema:
  - Tables: `profiles`, `categories`, `groups`, `group_members`, `expenses`.
  - Enums: `group_role`, `expense_source`, `expense_status`.
  - 17 RLS policies (all scoped TO authenticated), 4 indexes.
  - 3 SECURITY DEFINER helpers in a `private` schema
    (`is_group_member`, `is_group_owner`, `shares_group_with`) to avoid RLS
    recursion. FORCE RLS is deliberately OFF (helpers rely on owner exemption).
  - Triggers: `handle_new_user` (creates profile + seeds 8 default categories:
    Food, Travel, Rent, Utilities, Shopping, Health, Entertainment, Other),
    `handle_new_group` (adds creator as owner member — resolves group-creation
    deadlock), `set_updated_at` on expenses.
  - `expenses` supports on-behalf entries: `user_id` (whose expense) +
    `created_by` (who entered it), both must be group members for group
    expenses. UPDATE policy is hardened (repeats the full insert predicate) and
    validates category ownership.
- **Migration 002** applied — grants USAGE on schema `private` + EXECUTE on
  the 3 RLS helpers to `authenticated`. Policy expressions run with the
  CALLING role's privileges (001 wrongly assumed owner evaluation), so
  without these grants any policy touching a helper failed with 42501. Safe:
  `private` is not API-exposed, so no RPC surface. Includes a self-check DO
  block asserting the grants.
- Generated DB types in packages/shared, re-exported from the barrel.
- Supabase clients: browser (`src/lib/supabase/client.ts`), server
  (`src/lib/supabase/server.ts`), session-refresh middleware
  (`src/middleware.ts` + helper). getAll/setAll pattern, verified against
  @supabase/ssr 0.12.5 types.
- **Auth UI**: `/login` is **Google-only** (since 2026-09-09): one
  "Continue with Google" button, callback-error slot, invite-link `next`
  handling and "Sign in to join the group…" copy. The email+password form,
  signup toggle and "check your email" state were removed (git history
  before 2026-09-09 has them) until custom SMTP exists — with OAuth, sign-in
  and account creation are the same action, so there is no signup mode.
  **Consequence**: dashboard-created test users (no Google identity) can no
  longer sign in through the UI; multi-member testing needs real Google
  accounts. OAuth callback at `/callback` (still handles `?code=` exchange
  and `error`/`error_description` bounce-back; email-confirmation links
  would also land there if the form ever returns). Google OAuth configured
  2026-09-06: Google Cloud
  project "SpendWise" (OAuth client "SpendWise web", redirect URI
  `https://ymsixpeyipgtetfucnkp.supabase.co/auth/v1/callback`), provider
  enabled in Supabase with "allow without email" OFF, Site URL
  `http://localhost:3000`, redirect allow-list `http://localhost:3000/**`.
  Add the production origin (`https://<host>/**`) when deploying.
- **Authenticated home page** at `/`: server component using `getClaims()`,
  redirects signed-out users to `/login`; header (wordmark, nav tabs,
  account menu — see "Mobile layout" for the current `AppHeader`).
- **Personal expense CRUD** on the home page: server-fetched list (category
  joined, newest first, `group_id is null`), add/edit/delete via client
  components + browser client + `router.refresh()`. Shared `ExpenseForm`
  handles add and inline edit (amount, category picker, date, description).
  Money helpers live in `packages/shared/src/money.ts` (string-parse to
  integer minor units, Intl-based formatting, `DEFAULT_CURRENCY = "INR"`).
- **Category management UI** at `/categories`: server-fetched list with
  per-category expense counts (PostgREST `expenses(count)` aggregate under
  RLS), add/edit/delete via client components (`CategoryForm`, `AddCategory`,
  `CategoryItem`). Name + colour (preset swatches or native colour input);
  `icon` column exists but is not exposed in the UI yet. Unique-name violation
  (23505) mapped to a friendly message. Delete confirm states how many expenses
  become uncategorised (FK is `on delete set null`). Shared `AppHeader`
  (wordmark + nav + account menu) used by `/` and `/categories`; list-row
  icons live in `components/icons.tsx`.
- **Filtered list views** on `/`: filter by category (incl. "Uncategorised")
  and date range (Today / This week / This month / This year / Custom
  from–to). Filter state lives in URL search params (`category`, `range`,
  `from`, `to`) — `lib/expense-filters.ts` parses/validates them server-side
  (UUID + date shape checks, swaps inverted bounds, ignores a preset without
  bounds) and the server component applies them to the query. Preset bounds
  are computed in the browser (`presetDateRange` in
  `packages/shared/src/dates.ts`, Monday-start weeks) so they follow the user's
  local timezone. The filter bar mirrors the chosen filters optimistically
  (`useOptimistic` + `useTransition` around `router.replace`) so chips select
  instantly instead of after the server round-trip, with an "Updating…" hint
  while pending. Shows a count + per-currency total for the filtered set and
  a distinct "no matching expenses" empty state. "By user" filtering is
  deferred to the Groups step (only meaningful for group expenses).

- **Migration 003** applied — `profiles.email` (mirror of `auth.users.email`;
  set in `handle_new_user`, kept in sync by an `on_auth_user_email_updated`
  trigger, backfilled) + `public.add_group_member_by_email(_group_id, _email)`
  SECURITY DEFINER RPC (owner check runs BEFORE the email lookup so non-owners
  learn nothing; user-facing error messages are raised verbatim and shown
  as-is by the client; EXECUTE granted to `authenticated` only). Accepted
  trade-off: an owner learns whether an email has an account — invite links
  (migration 011) avoid this. Co-members can see each other's email via the
  existing profiles SELECT policy.
- **Groups UI (membership)**: `/groups` lists the user's groups (member count,
  Owner badge) with a create form (`AddGroup` → `GroupForm`, navigates to the
  new group; the id is minted client-side with `crypto.randomUUID()` because
  `.insert().select()` fails RLS — RETURNING is checked against the SELECT
  policy before the AFTER trigger makes the creator a member). `/groups/[id]`
  shows the group (404 for non-members — RLS
  filters, page calls `notFound()`), members list (`MemberItem`: avatar or
  initial, display name → email → "Unknown member" via `memberLabel`, role,
  "You"), owner-only add-by-email (`AddMember` → RPC), owner-only remove
  member, rename/delete group (`GroupActions`), leave group for members and
  co-owners (the sole owner cannot leave — delete instead; UI-only guard, the
  DB-level last-owner guard stays in the backlog). "Groups" added to
  `AppHeader` nav; `isUuid` exported from `lib/expense-filters.ts`.
- **Group expenses**: `ExpenseForm` has a Group picker (Personal / each group
  / "+ New group…" which creates the group inline, client-minted id, then the
  expense — if the expense insert fails the form re-targets the now-existing
  group so a retry doesn't duplicate it) and, for a group, a "Paid by" member
  picker (sets `user_id`; `created_by` is always self; RLS enforces both).
  Editing can move an expense between Personal and groups. `ExpenseItem`
  shows group name + "Paid by …" and hides edit/delete unless
  `created_by` is the viewer; another member's category is invisible under
  RLS (categories are per-user) so their rows show no category label rather
  than "Uncategorised". Home `/` list: `group` + `member` URL params
  (`Personal` default = own, `group_id is null`; a group = all members'
  expenses; `member` narrows by payer). Group detail page shows the group's
  expenses (add preset to the group, count + totals, "Filter" link to
  `/?group=<id>`). Shared bits: `lib/expenses.ts` (`EXPENSE_SELECT` embed —
  `payer:profiles!expenses_user_id_fkey` because expenses has two FKs to
  profiles — `GROUP_OPTION_SELECT`, `toGroupOption`, `totalsByCurrency`) and
  `components/expense-list.tsx` (list card + empty state). `lib/types.ts`:
  `ExpenseListItem` (replaces `ExpenseWithCategory`), `GroupOption`,
  `GroupMemberOption`.
- **Global cursor fix**: Tailwind v4 preflight resets buttons to
  `cursor: default`; `globals.css` restores `cursor: pointer` on enabled
  buttons / `[role=button]` / submit inputs / `summary` in `@layer base`.
- **Migration 004** applied — `expense_splits` (`expense_id`, `user_id`,
  `amount_minor_units > 0`; PK (expense_id, user_id); cascade from both
  FKs; index on `user_id`). Grants: explicit REVOKE ALL then
  `select, insert, delete` to `authenticated` (no UPDATE — the client
  replaces the whole set). RLS: SELECT if you can read the expense (subquery
  under the expenses policy), INSERT only by the expense's `created_by` for a
  group expense with a participant who is a current member, DELETE only by
  `created_by`. **Sum invariant** (no splits, OR group expense whose splits
  sum exactly to `amount_minor_units`) is enforced by two DEFERRABLE
  INITIALLY DEFERRED constraint triggers — `expense_splits_check_sum` (any
  split row change) and `expenses_check_splits` (UPDATE OF
  amount_minor_units, group_id; also refuses a group change while splits
  exist) — both SECURITY DEFINER wrappers around
  `private.assert_expense_splits(uuid)`. Deferred so a multi-row insert is
  judged at commit. Verified behaviourally via `db query` (mismatched sum,
  amount change while split, group move, non-member participant,
  non-creator write, re-split flow).
- **Expense splitting UI**: `ExpenseForm` shows "Split between" member
  checkboxes for a group expense (default: everyone; new inline group: just
  you; untick all = un-split) with a live per-member share preview
  (`splitEqually` in `packages/shared/src/money.ts`: floor + remainder one
  unit each to the first participants in member order). Save order keeps the
  DB invariant at every request boundary: delete splits → update expense →
  insert splits; on create, the expense id is client-minted and a failed
  split insert leaves the form open with `savedExpenseId` so a retry updates
  rather than duplicates. Splits are only rewritten when amount, group or
  participant set changed. `ExpenseListItem.expense_splits` is embedded via
  `EXPENSE_SELECT`; `ExpenseItem` meta shows "Not split" / "Split N ways ·
  your share ₹x". Group page: `balancesByMember` (`lib/expenses.ts`) credits
  the payer and debits each participant per currency (un-split expenses
  ignored, so balances net to zero); `MemberItem` shows +green / −red /
  "Settled up" once the group has any split expense. Known gaps: a member
  who leaves keeps their share but is not listed, so visible balances no
  longer sum to zero and re-saving that expense drops them; deleting a
  profile that is in someone else's split is blocked by the sum check.

- **Migration 005** applied — `revoke all` on the five migration-001 tables
  from `public, anon, authenticated`, then re-grant exactly what 001's
  section 7 intended (`profiles`: select/update; `group_members`:
  select/insert/delete; `categories`, `groups`, `expenses`:
  select/insert/update/delete; `anon`: nothing). Self-check DO block walks
  every table × all seven privileges for `authenticated` and `anon` and
  inspects the ACL via `aclexplode()` for a leftover PUBLIC entry. Verified
  live: authenticated UPDATE on group_members and any anon read now fail
  with 42501 at the grant layer, before RLS. `postgres` / `service_role`
  untouched.

- **Stats dashboard** at `/stats` ("Stats" in `AppHeader` nav): personal
  expenses only (`user_id` = self, `group_id is null`, `status =
  'confirmed'`; group reports stay in the backlog). The server page fetches
  lean rows (`StatsExpense`) since 1 Jan of last year in 1000-row pages
  (PostgREST `max_rows`) and hands them to the client `StatsDashboard`,
  which computes everything in the browser so periods follow the user's
  local timezone (`useSyncExternalStore` mounted gate — "now" only exists
  after hydration; placeholders render until then). KPI row = four
  `StatTile` buttons (Today / This week / This month / This year: total per
  currency, count, % change vs the like-for-like previous period —
  `previousPeriodRange` in `packages/shared/src/dates.ts` shifts the
  month-to-date range back one month/year with day clamping) which also
  select the period for the charts below (default: month). Charts:
  `CategoryBars` (horizontal bars, largest first, category colour dot +
  amount + share, "Uncategorised" for null, "Deleted category" if the id no
  longer resolves) and `SpendColumns` (inline-SVG single-series columns,
  daily for week/month, monthly for year, hidden for Today; hover/focus
  tooltip per column, max column direct-labelled, nice tick steps, container
  measured with `ResizeObserver` so text never scales). Both cards have a
  "Show as table" `<details>` twin. Charts use the dominant currency of the
  period with a note when others are excluded; tiles go compact ("₹1.2L")
  from 1,00,000 major units. Aggregation lives in
  `packages/shared/src/stats.ts` (`expensesInRange`, `sumByCurrency`,
  `totalsByCategory`, `totalsByBucket`, `percentChange`); date helpers
  `listDays`/`listMonths`/`fromLocalDateString`; money
  `formatMinorUnitsCompact`. Single-series colour is the brand emerald
  (validated ≥3:1 on both surfaces), category identity comes from the dot
  beside the label, not the bar.

- **Migration 006** applied — `settlements` (`group_id`, `from_user_id`
  payer, `to_user_id` payee, `created_by`, `amount_minor_units > 0`,
  `currency`, `settled_on` date, `note`; `from <> to` check; cascade from
  groups and all three profile FKs; index `(group_id, settled_on desc)`).
  Kept separate from `expenses` so payments never appear as spending.
  Grants: explicit REVOKE ALL then `select, insert, delete` to
  `authenticated` (no UPDATE until migration 010 added a column-level
  one). RLS: SELECT for
  group members; INSERT only if `created_by` = self, self is one of the
  two parties, and both parties are current members (nobody records a
  payment between two others); DELETE by either party while still a
  member. Self-check DO block covers RLS, policy count, all seven
  privileges, the PUBLIC ACL entry and the check constraint. Verified
  live via rolled-back `db query` transactions (party/non-party/outsider
  inserts, payee recording on payer's behalf, non-party delete = 0 rows,
  UPDATE and anon SELECT fail 42501 at the grant layer).
- **Group balances & settle up** on `/groups/[id]`: `lib/balances.ts`
  `groupLedger(expenses, settlements)` builds a **direct pairwise ledger**
  (per unordered member pair, per currency: participants owe the payer
  their share; a settlement credits the payer and debits the payee) and
  derives per-member net balances from it, so both views agree and net to
  zero. Debts are not simplified across the group (Splitwise "simplify
  debts" OFF) so every number is traceable to expenses between two people.
  UI: a "Balances" section (shown once anything is split or paid) with
  `BalanceSummary` ("Overall, you owe / are owed …" per currency), a debts
  card (`DebtItem`: the viewer's pairs first — "You owe X" red / "X owes
  you" green with a **Settle up** / **Record payment** button — then other
  members' pairs read-only, "Between other members"), and a `<details>`
  list of recorded payments (`SettlementItem`: "X paid Y", date, recorded
  by, note, delete for either party). `SettleUpForm` (modelled on
  Splitwise's record-payment screen): direction fixed by the debt, amount
  prefilled with the debt but editable (live hint for partial payments or
  overpaying, which flips the debt), date, optional note, "recorded outside
  PocketPirate, no money is moved" notice. A party who has left the group is
  labelled "a former member" and gets no settle button (RLS needs both to
  be members). `ExpenseItem` now shows **"you lent ₹x" / "you borrowed
  ₹x" / "not involved"** under the amount for split group expenses.
  `MemberItem` net balances include settlements. Icons added:
  `BanknoteIcon`, `InfoIcon`. `lib/types.ts`: `Settlement`, `MemberLabels`.
- **Group page layout (compact, no tabs)**: header = title + owner/leave
  actions (`GroupActions`), then an "N people" chip (`MembersDialog`) that
  opens a native `<dialog>` (`components/modal.tsx`: `showModal()`, body
  scroll lock, backdrop/Escape close, children mounted only while open)
  holding the whole members UI (list with net balances, owner-only add by
  email and remove). Below: the Balances section, then an **Activity
  timeline** (`GroupTimeline`) merging expenses and recorded payments,
  newest first (date, then `created_at`), grouped under month headings,
  with each row showing "added 8:50 pm" (`AddedAt`: client-only after
  hydration via `useSyncExternalStore`, since the server can't know the
  browser timezone; shows the day too when it differs from the entry's
  date). **Add expense is a fixed bottom-right button** (`AddExpenseFab`)
  opening `ExpenseForm` in the modal; `main` has bottom padding so the last
  row is never covered. The inline `AddExpense` and `ExpenseList` remain in
  use on `/`. Icons added: `UsersIcon`, `PlusIcon`.
- **Row alignment convention**: every list row that may or may not carry
  trailing action buttons reserves a fixed-width slot for them (`w-15` for
  the edit+delete pair on expense and payment rows, `w-7` for the remove
  icon on member rows, `w-32` for the Settle up / Record payment button on
  debt rows), so amounts share one right edge across the list. Keep this
  when adding new row types or actions. **The slot only exists from `sm`
  up** (see "Mobile layout" below): on phones the actions wrap onto their
  own line under the amount (`w-full` + `flex-wrap` on the row; a row
  without actions renders a `hidden sm:block` placeholder instead) and the
  debt row's button wraps onto its own line under the amount
  (`max-sm:basis-full`; a row without a button renders no line,
  `max-sm:hidden`), so amounts still share the right edge without stealing
  width from the name. **Member rows carry no right-aligned amount** since
  2026-10-14 (their figures live in the full-width strip); the `w-7` slot
  stays so name lines end at the same place. **Name sentences never
  `truncate`**: "X owes Y" (`DebtItem`) and "X paid Y" (`SettlementItem`)
  are `break-words` and wrap to a second line — a clipped name is useless
  (phone screenshot 2026-10-14: "nitin yadav owes y…"). Only descriptions,
  emails and meta lines may truncate.

- **Migration 007** applied — leave/remove guards on `group_members`:
  `group_members_guard_delete`, a BEFORE DELETE row trigger
  (`public.guard_group_member_delete()`, SECURITY DEFINER, owned by
  postgres) that (1) blocks the **last owner** from leaving ("The only
  owner cannot leave the group. Delete the group instead.") and (2) blocks
  leaving/removal with an **open balance**, via
  `private.has_unsettled_balance(group_id, user_id)` (EXECUTE revoked from
  API roles; reached only through the trigger). "Open" is judged **per
  counterparty and per currency** — the same direct pairwise ledger
  `groupLedger` shows — not on the net position, so owing A while being
  owed the same by B still blocks (since migration 009 this is the
  `simplify_debts = false` branch; when on, net position decides).
  Expenses of every status count, as in the client. Messages are user-facing and shown verbatim; wording is
  first-person when `auth.uid()` is the leaver, third-person when an owner
  removes someone. **Cascades pass**: the trigger returns early when the
  group or the profile row is already gone in the transaction (group
  delete / account delete), so those paths behave as before. Self-check DO
  block asserts the helper is SECURITY DEFINER and non-executable by
  `authenticated`/`anon`, the trigger is exactly BEFORE DELETE ROW, and
  the function owner. Verified live via a rolled-back DO block (11 cases:
  clean co-owner leaves, owed owner blocked, sole owner blocked after
  co-owner removed, net-zero-but-pairwise-open blocked, owner removing an
  indebted member blocked, leave allowed after settling, non-owner remove
  still 0 rows under RLS, group delete cascades with open balances, profile
  delete cascades, helper not callable). Generated types unchanged.
  UI: `GroupActions` takes `leaveBlocker: "sole-owner" | "unsettled" |
  null` (replaces `canLeave`) and shows a hint instead of the Leave button
  (`myDebts.length > 0` on the group page, matching the trigger); an
  owner's remove attempt on an indebted member surfaces the trigger
  message inline under the member row (existing error slot).

- **Unequal splits** in `ExpenseForm`: a "Split method" segmented control
  (Equally / Amounts / Shares / Percent) beside "Split between". Checkboxes
  still choose the participants; in the non-equal modes each ticked member
  gets a small input (exact amount in the expense currency, integer share
  count, or percentage with up to two decimals) and a live computed share.
  All modes resolve to one `Map<userId, minorUnits>` via `planSplit`,
  which also produces the footer status line ("₹300 of ₹500 assigned ·
  ₹200 left", "33.33% of 100% assigned · 66.67% left", "too small to split
  N ways like this") and the save-blocking error; the save then writes those
  rows exactly as before (delete → update → insert), so the DB sum invariant
  is unchanged. Proportional modes use `splitByWeights` in
  `packages/shared/src/money.ts` — largest-remainder allocation with BigInt
  intermediates so parts always sum exactly to the total; percentages are
  integer basis points (`PERCENT_BASIS`, `parsePercentToBasisPoints`,
  `basisPointsToInputValue`). Switching method prefills only blank inputs
  (equal shares of the amount / "1" / 100 ÷ n) so typed numbers survive
  toggling; a member ticked while in Shares mode gets "1", in the other
  modes the user must fill their value. Editing an expense whose saved rows
  are not an equal split opens in Amounts mode with the saved amounts (the
  rows only record outcomes, not the method used). `splitsChanged` now
  compares people *and* amounts (`sameShares`). No schema change.

- **Migration 008** applied — `expense_payers` (`expense_id`, `user_id`,
  `amount_minor_units > 0`; PK (expense_id, user_id); cascade from both
  FKs; index on `user_id`), a mirror of `expense_splits` for **"paid by
  multiple people"** (design decision 2026-09-05: table, not a "save as N
  expenses" client shortcut). **No payer rows = `expenses.user_id` paid it
  all** (every existing row). With rows: they must sum exactly to
  `amount_minor_units` and **must include `expenses.user_id`**, which stays
  the "primary" payer so single-payer readers (lists, stats, SELECT policy)
  keep working. Grants: REVOKE ALL then `select, insert, delete` to
  `authenticated` (no UPDATE — replace the set). RLS: SELECT if you can
  read the expense, INSERT only by `created_by` for a group expense with a
  payer who is a current member, DELETE by `created_by`. Invariant via two
  DEFERRABLE INITIALLY DEFERRED constraint triggers —
  `expense_payers_check_sum` (row changes) and `expenses_check_payers`
  (UPDATE OF amount_minor_units, group_id, **user_id**; refuses a group
  change while payer rows exist) — around
  `private.assert_expense_payers(uuid)`. Client save order becomes: delete
  splits → delete payers → update expense → insert payers → insert splits.
  **Ledger rule for several payers (the client must mirror it exactly):**
  per split expense, each person's net = paid − share; creditors sorted by
  net desc then user_id, debtors by |net| desc then user_id, each side laid
  end to end along [0, D); a debtor owes a creditor the overlap of their
  intervals. Exact integers, deterministic, reduces to the old rule for one
  payer. `private.has_unsettled_balance` (migration 007) was rewritten on
  this rule (same signature/grants). Verified live via a rolled-back DO
  block (14 cases: multi-payer save, guard attribution 300/100 zeroed by
  matching settlements, sum mismatch, user_id not a payer, outsider payer
  42501, non-creator write, amount / user_id / group change while payers
  exist, personal-expense payers, re-record flow, single-payer regression,
  member/outsider/anon reads, cascades). Types regenerated
  (`expense_payers` only).
- **Multi-payer ledger + display** (client reads payer rows; the form
  still writes none): `packages/shared/src/ledger.ts` holds the
  attribution so mobile can reuse it — `attributeExpenseDebts(payers,
  splits)` (net-then-overlap as a two-pointer sweep over creditors sorted
  net desc / debtors |net| desc, ties by plain `<` on user_id, never
  `localeCompare`), `expensePayers(expense)` (rows, or `[user_id →
  amount]` when there are none) and `expenseNetFor(userId, …)` (paid,
  share, net). Cross-checked against the migration's SQL CTE over VALUES
  via `db query`: 40 random cases, 128 debts, identical. `groupLedger`
  (`lib/balances.ts`) now skips un-split expenses and feeds every split
  one through `attributeExpenseDebts`, so debts, member balances and the
  leave guard's `myDebts` mirror agree with `has_unsettled_balance`.
  `EXPENSE_SELECT` embeds `expense_payers(user_id, amount_minor_units)`;
  `ExpenseListItem.expense_payers` / `ExpensePayer` in `lib/types.ts`.
  `ExpenseItem` meta says "Paid by Alice, Bob and you" for several payers
  (largest amount first, viewer last as "you", the primary payer's label
  from the embedded profile, others from the `GroupOption` members, a
  missing member = "a former member"); the position line under the
  amount is now paid − share: "you lent" (green) / "you borrowed" (red) /
  "even" (paid exactly your share; new label) / "not involved". The
  timeline and the home list get this for free.
- **Multi-payer form** (`ExpenseForm`): the "Paid by" select gains a
  "Several people…" option (only when the group has more than one member)
  that opens a "Who paid what" member list — checkbox + amount per payer,
  the previously selected payer pre-ticked — with a live footer ("₹300 of
  ₹500 paid · ₹200 left", "Tick everyone who paid.") that also blocks the
  save. Exact-amount parsing/summing is shared with the Amounts split
  mode (`planExactAmounts`; the split plan's field is now `amounts`, the
  row comparer `sameAmounts`). Two or more payers write `expense_payers`
  rows; exactly one resolves to a plain `user_id` with no rows. The
  primary payer (`expenses.user_id`) is the last single choice if they
  paid, else the largest payer, ties by id (`primaryPayer`) — balances
  come from the rows, so the choice is cosmetic. Save order is delete
  splits → delete payers → update → insert payers → insert splits. Payer
  rows are rewritten when the amount, group, primary payer or rows
  change; split rows when the amount, group or shares change; a delete
  is skipped when the row is known to have none. A `rowsDirty` flag is
  set once a save has deleted rows, so a retry after a half-failed write
  rewrites both sets regardless of the stale `expense` prop. Editing an
  expense with payer rows opens in several mode with its rows; switching
  group resets to a single payer. Verified live via a rolled-back
  transaction as the creator (create with 2 payers / 3 splits, edit
  changing amount + primary payer + rows, back to one payer, and a
  primary-payer change with rows present correctly refused).
- **Migration 009** applied —
  `groups.simplify_debts boolean not null default false` plus a rewrite of
  `private.has_unsettled_balance` (same signature/grants/caller) that
  reads the flag: **pairwise** per counterparty when off (as before),
  **net position per currency** when on. Both come from the same `mine`
  CTE (the member's net with each counterparty) over migration 008's
  unchanged ledger CTE; a missing group row coalesces to pairwise. No new
  grant or policy: owners flip the flag through the existing table-wide
  UPDATE grant + owner-only policy. Self-check asserts the column shape,
  that `authenticated` may update it and `anon` cannot read it, that the
  function is SECURITY DEFINER, non-executable by API roles and mentions
  `simplify_debts`. Verified live via a rolled-back `db query` run of the
  migration + a DO block (7 cases: net-zero-but-pairwise-open member
  blocked when off / allowed when on, net −100 blocked when on, allowed
  after settling the simplified debt, sole owner still blocked, all three
  pairwise debts blocked again after switching off, helper returns
  true/false across the flip).
- **Simplify debts** toggle on `/groups/[id]`: `groupLedger(expenses,
  settlements, { simplify })` (`lib/balances.ts`) still builds the pairwise
  ledger and the net balances, then, when on, shows a **plan + payments**
  (since 2026-10-14): the plan is everyone's net position **from expenses
  alone**, per currency, re-paired by `debtsFromNets` (the per-expense
  sweep in `packages/shared/src/ledger.ts`; same function the DB rule
  mirrors) — fewer rows, but you may owe someone you never split with;
  recorded payments are then **netted into the plan's rows pair by pair**,
  so a payment only ever reduces the row between those two people, and
  paying more than the row shows as money owed back to the payer, never
  rerouted through anyone else. **Then circular debts are cancelled**
  (`cancelCycles`, 2026-12-18): if the rows form a loop (A owes B owes C
  owes A) in one currency, the loop's smallest row is subtracted from
  every row in it until none is left — nets unchanged, rows only shrink,
  no new pair. Found while testing: Thailand Trip had every net at 0 yet
  showed 6 rows in 3 loops (payments made against the old reshuffled
  plan), which also blocked everyone from leaving; it now shows none.
  Thailand 2026 (no loops) is unchanged. The cost: a payment that closes
  a loop shrinks rows of people outside that payment. Checked offline on
  the live data of Goa Trip, Thailand 2026 and Thailand Trip (a partial
  payment and an overpayment on every row: only that row moves, an
  overpayment flips to owed-back, rows sum to nets) and 3,000 random
  ledgers (no loops left, rows sum to nets). The rows always sum to the net balances
  (identical in both modes), so net ≠ 0 ⇒ in some row; the one gap with
  the guard: a member at net 0 who overpaid one person and still owes
  another has rows here (UI blocks leaving) while `has_unsettled_balance`
  (net position) would allow it — the UI is the stricter side, never the
  reverse. The plan is redone only when an expense changes (a late expense
  can reshuffle it; acceptable: "the expenses changed", unlike a payment
  moving other people's rows). **Why**: the previous version re-paired
  everyone from nets that *included* the payments, so recording nitin's
  ₹12,000 on Thailand 2026 reshuffled Abhinav's and Prantak's rows (user
  report 2026-10-14: "others who did nothing would think the app is
  malfunctioning"). A "sticky rerouting" alternative (route the expense
  ledger around anyone who both owes and is owed, then net payments in)
  was built and tested first (3,000 random ledgers, 0 reshuffles on
  on-row payments) and **dropped**: run on the real Thailand data it gave
  19 rows where the sweep gives 9, and because its routing differs from
  what people had already paid against, it showed Arihant as having
  overpaid by ₹5,360 when he paid exactly what the app said. Verified on
  the live group's data via `db query` + the compiled ledger (script in
  the session scratchpad): the plan reproduces the rows people first saw
  (nitin 19,993.97, Arihant 25,803.62, Ashutosh 26,801.60, …), nitin's
  payment moves only his row to 7,993.97, rows sum to nets; two "owed
  back" rows (you owe Shakti ₹1,140.29, Shubh owes Sanskar ₹263.88) are
  the one-time cost of payments made against the old reshuffled rows.
  `SimplifyDebtsToggle` (client
  `role="switch"`, in the Balances section header; disabled read-out for
  non-owners with a tooltip) updates `groups.simplify_debts` with
  `.select("id").maybeSingle()` so a policy-filtered update surfaces as
  "Only an owner can change this", then `router.refresh()`. The section
  copy switches between "Direct debts … between two people" and
  "Simplified into fewer payments … you may owe someone you never split
  with" (now "…from everyone's share of the expenses… Recording a payment
  only changes the row between those two people").
  Settle-up, `DebtItem`, `MemberItem` and the leave blocker
  (`myDebts.length > 0`) are unchanged and stay consistent with the
  trigger in both modes.

- **Expense details dialog**: on any group expense row (group timeline and
  `/`), the title is a button opening `ExpenseDetails` in the shared `Modal`
  ("Expense details"): header (title, long date, category if visible, group,
  "Added by …", added time, amount), a "Paid by" list (largest first), a
  "Split N ways" list of every participant's share, and "Who owes whom for
  this" — `attributeExpenseDebts(payers, splits)` rendered as "X owes Y"
  rows (viewer's red/green), i.e. exactly the per-expense debts the group
  ledger sums, with an un-split expense saying it changes no balance.
  "Edit expense" in the footer (creator only) closes the dialog and opens
  the inline `ExpenseForm`. `expenseMemberNamer(expense, groups, userId)`
  (exported from `expense-details.tsx`) is the one place that names people
  on an expense — "you", the primary payer from the embedded profile,
  current members from the `GroupOption`, else "a former member"; the
  `sentence` option capitalises only those two placeholders — and
  `ExpenseItem`'s meta line now uses it too. Personal expense titles stay
  plain text (nothing beyond the row to show). No schema change.

- **Migration 010** applied — editing a recorded payment. A **column-level**
  `grant update (amount_minor_units, settled_on, note)` on `settlements`
  to `authenticated` (no table-wide UPDATE, so `has_table_privilege`
  stays false and writes to `from_user_id`, `to_user_id`, `group_id`,
  `created_by`, `currency` fail 42501 at the grant layer) plus
  `settlements_update_party_members`: USING = WITH CHECK = the caller is
  a party **and both parties are current members** (stricter than
  DELETE, which only needs the caller to be a member: a former member's
  balance is zero by construction and can never be settled again, so an
  edit must not reopen one). Self-check asserts 4 policies, the exact
  column set via `has_column_privilege`, and nothing for `anon`. Verified
  in a rolled-back DO block (12 cases: payer/payee edit 1 row, third
  member 0 rows, party/currency/recorder/group columns 42501, zero amount
  23514, anon 42501, edit after the counterparty leaves 0 rows while
  delete still works). No type change (grants only).
- **Edit a recorded payment**: `SettleUpForm` takes either `debt` (record)
  or `settlement` (edit) — edit mode prefills amount/date/note, titles
  "Edit payment" / "Save changes", drops the "owed" hint, notes that who
  paid whom is fixed (delete and re-record to turn it around), and
  updates with `.select("id").maybeSingle()` so a policy-filtered update
  shows an explanatory error instead of silently succeeding.
  `SettlementItem` gets a pencil in its `w-15` slot (before the trash)
  for a party while both parties are in `labels`, opening the form
  inline in place of the row like expense rows do.

- **Migration 011** applied — `group_invites` (`group_id` **unique** →
  one live link per group, cascade; `token` unique, `^[0-9a-f]{64}$` =
  two `gen_random_uuid()`s since pgcrypto is not installed; `created_by`
  cascade from profiles; `expires_at`, set to **30 days** on create).
  Grants: REVOKE ALL then `select, delete` to `authenticated` (no
  INSERT/UPDATE — only the RPC writes). RLS: SELECT and DELETE for owners
  only (`private.is_group_owner`), so the token never reaches a
  non-owner. Three SECURITY DEFINER RPCs, EXECUTE to `authenticated`
  only: `create_group_invite(_group_id) → token` (owner check, deletes
  the old row and mints a fresh token + expiry = "reset"),
  `preview_group_invite(_token) → table(group_id, group_name,
  member_count, already_member, invited_by)` (zero rows for an unknown or
  expired token; `invited_by` is the inviter's display name only, never
  their email, since links get forwarded) and `accept_group_invite(_token)
  → group_id` (inserts a `member` row; no-op if already a member; raises
  "This invite link is invalid or has expired."). Self-check covers RLS,
  policy count, exact grants, the PUBLIC ACL entry, the unique group_id
  and, per function, EXECUTE for authenticated / none for anon /
  SECURITY DEFINER. Verified live via a rolled-back `db query` run of the
  migration + a 16-case DO block (create, reset rotates, member/outsider
  refused, outsider sees no row, preview as outsider, bogus/stale token
  empty, accept joins as member, second accept no-op, already_member,
  member sees/deletes nothing, UPDATE 42501, expired token refused,
  anon EXECUTE/SELECT 42501, owner delete, group-delete cascade). Types
  regenerated.
- **Invite links UI**: `InviteLink` (owner-only, top of the members
  dialog above add-by-email): "Create link" → readonly URL
  `<origin>/join/<token>` + Copy (clipboard, "Copied" for 2 s), expiry
  date ("This link has expired. Reset it…" in red when past — judged by
  the server via `toGroupInvite` in `lib/invites.ts` because the React
  purity lint forbids `Date.now()` in render), Reset (RPC again) and
  Remove (RLS delete). The page fetches `group_invites` for the group
  with `.maybeSingle()` — RLS hands it back only to owners — and passes
  `GroupInvite | null` (`lib/types.ts`) to `MembersDialog`. `/join/[token]`
  (server page): signed-out → `redirect("/login?next=/join/<token>")`;
  signed-in → `preview_group_invite` → "invalid or expired" card, "You're
  already in X" with an Open link, or "<name> invited you to join X · N
  people so far" with `JoinGroup` (client button → `accept_group_invite`
  → `router.replace("/groups/<id>")`). **Login `next` support**:
  `lib/safe-path.ts` `safeRelativePath` (relative path only; rejects
  `//`, absolute URLs and backslashes — used by `/callback`, `/login` and
  the form). `/login` redirects an already-signed-in visitor to `next`,
  the form sends password sign-in to `next`, and both email-confirmation
  (`emailRedirectTo`) and Google (`redirectTo`) go to
  `/callback?next=…`, which already forwarded to `next`. The form's
  subtitle says "Sign in / Create an account to join the group you were
  invited to" when `next` starts with `/join/`. **Note**: Supabase's
  redirect allow-list must accept `/callback?next=…` — gotrue matches on
  hostname against the Site URL, so a same-host deploy passes, but add
  `https://<host>/callback**` (or `/**`) under Authentication → URL
  Configuration when deploying.
- **Mobile layout** (single breakpoint, Tailwind `sm` = 640px; the layout
  was desktop-only before and fell apart at 375px). **`AppHeader`** =
  wordmark, the nav as **underline tabs** (`NAV` array; active tab
  `border-b-2 border-emerald-600`, `aria-current="page"`; the nav has
  `-mb-px` so the underline meets the header's bottom border) and an
  **`AccountMenu`** (gear icon, `components/account-menu.tsx`: a
  disclosure panel — aria-expanded/controls, not an ARIA menu — with
  "Signed in as <email>" and Sign out; closes on Escape / outside
  pointerdown; this is where theme and profile settings should go later).
  The old `SignOutButton` is gone. On phones the tabs form their own
  full-width row under the wordmark + gear (`order-last basis-full`, each
  tab `flex-1`); from `sm` up they sit inline (`sm:self-stretch`) on one
  4rem line. **Bare `grid` is a trap**: an implicit `auto` column sizes to
  the widest child, so a list of `truncate` rows overflows — always give
  the grid `grid-cols-1` (= `minmax(0,1fr)`) as the expense form's payer
  and split lists now do (this was the horizontal scroll in the New
  expense dialog). List rows (expense,
  payment, debt, member, category, group list) use `gap-3 px-4 py-3` on
  phones and the old `gap-4 px-5 py-4` from `sm`; expense/payment action
  icons and the debt row's button move under the amount on phones (see
  the row alignment convention). `Modal` pads `p-4 sm:p-5` and caps at
  `85dvh`. The home filter bar's category select + Clear take a full line
  under the date chips on phones (`w-full sm:ml-auto sm:w-auto`, select
  `flex-1`). Page `main` padding is `py-6 sm:py-10`. Group title is
  `min-w-0 break-words` with `shrink-0` action buttons. Stats was already
  responsive (2-up tiles, `sm:` grid in `CategoryBars`, `ResizeObserver`
  chart). Not done: safe-area insets for the FAB, a bottom-sheet modal.

- **PWA config**: `app/manifest.ts` (Next file convention → served at
  `/manifest.webmanifest`, link tag auto-injected): name/short_name
  "PocketPirate" (was "Spendwise" until 2026-09-18), `start_url`/`scope`/`id` = `/`, `display: standalone`,
  `theme_color` brand emerald `#059669` (splash + title bar before load),
  `background_color` `#fafafa`. Icons: white bold "P" on emerald —
  `public/icons/icon-192.png`, `icon-512.png` (rounded corners, purpose
  any) and `icon-maskable-512.png` (full-bleed); `app/icon.svg` (favicon)
  and `app/apple-icon.png` (180, full-bleed, iOS masks it) are picked up
  by Next's icon conventions. Rasterised once with macOS `qlmanage` from
  an SVG (no rsvg/ImageMagick on the machine); regenerate the same way if
  the mark changes. Root layout `metadata`: `applicationName`, title
  template `%s · PocketPirate` (login/join page titles are now the bare
  segment), `appleWebApp` (Next 16 emits the standard
  `mobile-web-app-capable` meta, not the `apple-` one); `viewport.themeColor`
  follows the header per colour scheme (`#ffffff` / `#18181b`). The
  create-next-app `favicon.ico` and the five boilerplate SVGs in `public/`
  were removed. **Service worker** `public/sw.js` (hand-written, no
  library), registered by `components/service-worker.tsx` from the root
  layout in **production only** — in dev it unregisters any worker on the
  origin so a stale `next start` worker can't break HMR. Policy: page HTML
  is **never cached** (every page is live per-user data); navigations are
  network-only with a precached `/offline` fallback (static page,
  `app/offline/page.tsx` + `RetryButton`; the worker also precaches the
  `/_next/static` assets its HTML references so it renders styled while
  offline); `/_next/static/*` is cache-first (content-hashed, capped at 200
  entries, oldest dropped); everything else — Supabase, RSC payload
  fetches, route handlers, non-GET — passes through untouched.
  `skipWaiting` on install + `clients.claim` (safe because no HTML is
  cached), navigation preload enabled, `VERSION` constant to drop caches.
  `next.config.ts` sets `Cache-Control: public, max-age=0,
  must-revalidate` on `/sw.js`; the middleware matcher skips `sw.js`,
  `manifest.webmanifest`, `icons/` and `.ico`. Verified with headless
  Chromium against `next start`: worker active, offline page + 12 assets
  precached, offline navigation served from the worker fully styled,
  static chunks 12/12 via the worker, RSC fetch still `text/x-component`
  from the network, back online restores real pages. Not done: an
  "update available" toast (a new deploy's worker takes over on the next
  navigation anyway), install prompt UI, safe-area insets.

- **Confirm dialog** (`components/confirm-dialog.tsx`) replaces every
  `window.confirm` (there were seven, all destructive: delete expense /
  payment / category / group, leave group, remove member, remove invite
  link; there were no `alert()`s — errors already render inline with
  `role="alert"`). A native `<dialog>` with `role="alertdialog"`,
  `aria-labelledby`/`describedby`, `max-w-sm`, red warning badge for the
  `danger` tone, consequence-first description, verb-labelled confirm
  button ("Delete expense", never "OK") and Cancel first in DOM order so it
  takes the initial focus; Escape and the backdrop cancel (ignored while
  pending). **The caller owns the async work**: it passes `pending` and
  `error` in, runs the action from `onConfirm`, and flips `open` off on
  success — so the dialog stays up with "Deleting…" while the request runs
  and shows a failure (e.g. the leave-guard trigger message) inside itself
  instead of vanishing. Buttons stack on phones (primary on top) and sit
  right-aligned from `sm`. `useNativeDialog(open)` was extracted from
  `Modal` (showModal/close + body scroll lock; now in
  `components/native-dialog.ts`) and is shared by both. Rule:
  **never call `window.confirm` / `alert` / `prompt`** — use
  `ConfirmDialog` for confirmations and the inline `role="alert"` slots
  for errors. `AlertTriangleIcon` added to `icons.tsx`.

- **Deployed to Vercel** (2026-09-06): project `spendwise-web` on the
  Hobby team, imported from GitHub `MayankMaurya7/spendwise`, root
  directory `apps/web`, Next.js preset, default build/install (Vercel
  reads pnpm 9.15.9 from `packageManager` and installs from the workspace
  root), Node 22. Production host **`https://spendwise-web-dun.vercel.app`**
  (`spendwise-web.vercel.app` was taken). Env vars
  `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` set for
  Production + Preview (same public values as `.env.local`). Every push to
  `main` deploys production; other branches get preview URLs. Supabase
  Auth → URL Configuration: Site URL = the production host, redirect
  allow-list = `http://localhost:3000/**` + `https://spendwise-web-dun.vercel.app/**`.
  Verified live with curl: `/` → 307 `/login`, `/join/x` → 307
  `/login?next=…`, `sw.js` (`application/javascript`, `must-revalidate`),
  `manifest.webmanifest`, `/offline` and icons all 200. Preview deploys
  use `*.vercel.app` hosts that are **not** on the allow-list, so OAuth
  from a preview URL falls back to the Site URL — add
  `https://spendwise-web-*.vercel.app/**` if that ever matters.
  Smoke-tested on a phone 2026-09-06: Google sign-in, add expense, open a
  group, install to home screen (standalone + splash), offline page and
  Retry — all working. **Phase 1 is complete.**

- **Migration 012 — group edit permissions** applied 2026-09-09
  (verified first in a rolled-back `db query` run of the migration + a
  13-case DO block). Enum `group_edit_policy` (`everyone` | `parties`) and
  `groups.edit_policy` (default `everyone`, existing groups included).
  Helpers (`private`, SECURITY DEFINER, EXECUTE to `authenticated` since
  policies run as the caller): `edits_open_to_all(group_id)` and
  `can_edit_expense(expense_id, user_id)` = current member AND (policy
  everyone OR creator OR primary payer `user_id`) AND **nobody involved
  has left** (primary payer, every payer row, every participant).
  Secondary payers are deliberately not "parties": the client deletes the
  payer rows before it updates the expense, so a permission that depended
  on them would vanish mid-save. Policies: `expenses_update_editor` /
  `expenses_delete_editor` (personal: creator; group: the helper; WITH
  CHECK keeps the member/payer shape but no longer requires `created_by`
  to be a member), `expense_splits_*_editor*`, `expense_payers_*_editor*`,
  `settlements_update_editor_members` / `settlements_delete_editor_members`
  (member AND (open OR party) AND both parties still members — delete now
  freezes too; before, a party could delete after the other had left).
  `expenses_guard_update` BEFORE UPDATE trigger (`guard_expense_update`,
  SECURITY DEFINER, postgres-owned): **`created_by` is immutable** ("Who
  added an expense cannot be changed.") and **`category_id` may only
  change to null or one of the caller's own** ("You can only file an
  expense under one of your own categories."), so an editor leaves the
  creator's (invisible) category alone; the category check moved out of
  the UPDATE policy's WITH CHECK for that reason (exempt when
  `auth.uid()` is null = postgres/dashboard). `set_simplify_debts(_group_id,
  _enabled)` SECURITY DEFINER RPC with a member check (EXECUTE to
  `authenticated` only) replaces the direct update — the groups UPDATE
  policy stays owner-only, which is how owners flip `edit_policy`.
- **Migration 013 — activity trail** applied 2026-09-09 (verified first,
  10 cases). `group_activity` (`group_id` cascade,
  `actor_id` → profiles set null, `entity_kind` enum `activity_entity`
  expense|settlement, `entity_id` no FK so the entry outlives the row,
  `action` enum `activity_action` created|edited|deleted, `changes` jsonb
  `{field: {from, to}}`, `snapshot` jsonb of the row after (before, for
  deleted), `created_at` default **`clock_timestamp()`** so ordering is
  strict inside one transaction). Grants: REVOKE ALL then `select` to
  `authenticated`; RLS SELECT for members; no client writes. Written by
  SECURITY DEFINER triggers (all postgres-owned, EXECUTE revoked from API
  roles) through `private.log_activity(...)`: `expenses_log_activity`
  (row; group move = deleted in old + created in new; fields amount,
  currency, date, description, paid_by, category), statement-level
  `expense_splits_log_inserted/deleted` and `expense_payers_log_inserted/
  deleted` with transition tables (keys `split` / `payers`, full row sets
  from → to), `settlements_log_activity` (amount, date, note). **Merge
  rule**: an 'edited' entry merges into the same actor's 'edited' entry
  for the same row from the last 2 minutes (from stays, to = latest, a
  field back at its start is dropped, an emptied entry is deleted) so the
  client's 5-request save is one line; the split/payer rows written right
  after 'created' fold into the creation, but a field change that soon is
  its own edit. Personal expenses are never logged. Group/profile
  cascades pass (guards check the parent still exists). Types regenerated
  after the push (a hand-mirrored version written earlier matched the
  generator byte for byte).
- **Client for 012/013**: `lib/permissions.ts` `expenseEditPermission` /
  `settlementEditPermission` mirror the policies and return a user-facing
  reason; `GroupOption.editPolicy` (from `GROUP_OPTION_SELECT`
  `edit_policy`). `ExpenseItem` / `SettlementItem` offer edit + delete on
  those terms (a former-member row shows neither). `SimplifyDebtsToggle`
  calls the RPC and is enabled for every member; `EditPolicyToggle`
  ("Anyone can edit" switch with the rule as helper text) is an
  **owner-only card in the members dialog** under Invite link / Add
  member (moved there 2026-09-09: the rule text under the Activity
  heading read as noise, and non-owners no longer see it at all — a
  read-only expense screen states the reason instead). The Activity
  header's "Filter" link to `/?group=<id>` was removed the same day.
  Both switches use the shared `components/switch.tsx`. The group page fetches `group_activity` and
  `GroupTimeline` interleaves `ActivityItem` rows ("Bob edited Groceries ·
  8:50 pm", native `<details>` collapsed to one quiet line, expanding to a
  from → to list via `lib/activity.ts` `describeActivity`; deleted rows
  show the snapshot; 'created' entries are skipped) and hands each
  expense its own trail. **Trail entries sit with their row, not at the
  top** (feedback 2026-09-09): the sort key is (row date, row
  `created_at`, entry `created_at`), so "Bob edited Groceries" sits
  directly above the Groceries row and a deleted row's entry sits on the
  date the snapshot remembers (`expense_date` / `settled_on`), falling
  back to the entry's own day. `lib/members.ts` holds `expenseMemberNamer`
  (moved from the deleted `expense-details.tsx`) + `groupMemberNamer`.
  **Never pass a function from a server component to a client one**:
  `GroupTimeline` (server) used to hand `ActivityItem` (client) a `nameOf`
  namer, which React refuses to serialise ("Functions cannot be passed
  directly to Client Components"), so the whole group page 500'd in
  production the moment its trail had an edit or delete entry (seen
  2026-09-09 on Goa Trip, right after the first edit). `ActivityItem` now
  takes `group: GroupOption | undefined` + `userId` and builds the namer
  itself; `ExpenseForm` passes the same. Reproduce this class of bug with
  a throwaway `app/<route>/page.tsx` fed fixture data against `pnpm dev`
  — dev mode prints the real message, production only a digest.
- **Expense screen** (`components/expense-screen.tsx`): tapping an expense
  row, its title or the pencil — and both "Add expense" buttons — opens a
  full-height native `<dialog>` (phones: covers the viewport, back arrow
  in the header, Escape = back, backdrop does not close; `sm`+: centred
  panel, max 90dvh). `ExpenseForm` renders a scrolling body + a **pinned
  footer** (Save / Cancel, `pb-[max(0.75rem,env(safe-area-inset-bottom))]`;
  `viewport.viewportFit = "cover"` in the root layout makes the inset
  real on iOS; the FAB got the same bottom offset). Field order:
  description, amount + date, category, group + paid by, who paid what,
  split, then read-only **"Who owes whom for this"** computed live from
  the form (`attributeExpenseDebts` on the current payers/shares — the old
  details dialog's section; **shown only when several people paid**, since
  with one payer it would just restate the split card, decision
  2026-09-09) and **History** (the expense's trail). A
  viewer who may not edit gets the same screen read-only (`readOnly` =
  the reason, every field disabled, footer = Close). A category the
  viewer cannot see shows as "Kept as set by <author>" and stays unless
  they pick one of their own. `ExpenseDetails` and the details `Modal`
  are gone; `Modal` remains for the members dialog.
- **Dates in server-rendered HTML are locale-free**: `formatDate`
  ("4 Sep 2026") and `formatMonth` ("September 2026") in
  `packages/shared/src/dates.ts` use a fixed English month table. Never
  call `toLocaleDateString(undefined, …)` in anything that reaches the
  HTML: Node renders en-US ("Sep 4, 2026"), the browser en-GB/en-IN
  ("4 Sept 2026"), and every expense row then fails hydration (seen
  2026-09-09 on `/groups/[id]`). The locale is fine only after hydration
  (`LocalTime` / `AddedAt`, the mounted-gated stats charts).
- **Navigation feel**: `loading.tsx` for `/` (in `app/(home)/` since 2026-12-18), `/groups`, `/groups/[id]`,
  `/categories`, `/stats` (`components/skeleton.tsx`: `PageSkeleton`
  renders the real `AppHeader` with the destination tab active plus
  `Bone` / `ListSkeleton` placeholders) so the shell paints on tap and
  Next prefetches to the boundary. `NavTabs` (client, in `AppHeader`)
  highlights the tapped tab immediately and dims its label while
  `useLinkStatus` is pending. **Still to do by hand**: Vercel → Settings →
  Functions → region `bom1` (Mumbai, beside the DB; Hobby defaults to
  `iad1`).

- **Renamed to PocketPirate** in code (2026-09-18; was "Spendwise"; the
  name research is in git history of this file, commit "docs: rename
  decision is PocketPirate"). Every user-facing string, `applicationName`,
  title template, manifest name/short_name and the three inline letter
  badges (`AppHeader`, login, offline) now say PocketPirate / "P"; the
  icon mark is a white "P" on the same emerald (`app/icon.svg`,
  `app/apple-icon.png`, `public/icons/*` regenerated with `qlmanage`).
  `sw.js` cache names are `pocketpirate-*`; its activate cleanup deletes
  both `pocketpirate-*` and the old `spendwise-*` caches so existing
  installs don't keep a stale pair (VERSION stays `v1` — the prefix
  change already makes the names new). Left alone on purpose: the
  comment on line 1 of migration 001 (applied history), the GitHub repo
  `MayankMaurya7/spendwise`, the Vercel project `spendwise-web` and the
  Google Cloud project "SpendWise" (dashboard renames, see item 4
  below). Branding is placeholder-level: the "P" mark and the
  "Track expenses solo or with your flatmates" description are unchanged
  in tone; a real pirate mark and colour decision are open.

- **Live on https://pocketpirate.com** (2026-09-18). Domain bought on
  Cloudflare Registrar (2-year term to 2028-09-18, auto-renew on).
  **Decision: Vercel keeps hosting and TLS; Cloudflare is registrar +
  DNS only, proxy OFF** (grey cloud) — no Cloudflare proxy in front of
  Vercel, no move to Workers; ignore Cloudflare's "Proxying is
  required…" banner (the proxy double-CDNs the app and can break
  Vercel's cert renewal). Vercel project `spendwise-web`:
  `pocketpirate.com` → Production (primary), `www.pocketpirate.com` →
  308 to the apex. Cloudflare DNS: two **CNAME** records (`@` and
  `www`, both → `5dc87a590dc32aa1.vercel-dns-017.com`, DNS only) —
  Vercel asks for a CNAME on the apex when it detects Cloudflare, which
  flattens it. Verified with dig/curl/openssl: Let's Encrypt cert,
  http → https 308, www → apex 308, manifest / sw.js / icons / offline
  all 200. Supabase Auth: Site URL `https://pocketpirate.com`,
  allow-list has `https://pocketpirate.com/**` + localhost + the
  vercel.app host (still works as a fallback); Supabase project display
  name is now "pocketpirate" (**the ref `ymsixpeyipgtetfucnkp` can never
  change**). Google Auth Platform → Branding: home page
  `https://pocketpirate.com`, authorised domains = the supabase.co host
  + `pocketpirate.com`, no logo, privacy/terms links empty. **Google
  sign-in and a brand-new account's sign-up confirmed working on the
  new origin.** The Google OAuth app is still in **"Testing"** status
  with 0 test users — Google does not enforce the test-user list for
  this app's basic scopes (email/profile/openid), so nobody is blocked,
  but don't rely on it (see item 3 below). The account chooser still
  says "continue to ymsixpeyipgtetfucnkp.supabase.co": authorised
  domains are an allow-list, not what is displayed — the line comes
  from the redirect URI. Fixes: brand verification (free, chosen, item
  3), Google Identity Services + `signInWithIdToken` on our own origin
  (free, code change), or a Supabase custom domain (Pro + add-on,
  ~$35/month, only once the app pays for it). Vercel Hobby is
  non-commercial — upgrade to Pro before charging users or showing ads.

- **Phone bottom tab bar** (2026-09-20, user feedback: tabs out of thumb
  reach; step 1 of the feedback plan below). `NavTabs` is still **one
  `<nav>` with one set of links**, restyled: below `sm` it is `fixed` to
  the bottom of the viewport (icon over an 11px label, four equal tabs,
  active = emerald-700 / emerald-400 text, `pb-[env(safe-area-inset-bottom)]`,
  `z-10`, under the AccountMenu panel's `z-20`; native dialogs are in the
  top layer so it never covers them); from `sm` up it is the old underline
  tabs in the header. This **supersedes the "tabs form their own row under
  the wordmark" description in "Mobile layout"**: the phone header is now
  one `h-14` row of wordmark + gear. The phone-only styles use `max-sm:`
  (not mobile-first + `sm:` undo) because a background on the nav at `sm`
  would paint over the header border its `-mb-px` underline sits on, and
  because `dark:` vs `sm:` colour precedence is then never in question.
  `globals.css` defines `--bottom-nav-h: 3.5rem` and
  `--bottom-nav-space` (= height + safe-area inset, **`0px` from `sm`**).
  **Rule: every page that renders `AppHeader` pads its `main` with
  `pb-[calc(var(--bottom-nav-space)+<gap>)]`** (1.5rem list pages and
  `PageSkeleton`, 7rem on `/groups/[id]` + its loading for the FAB, 4rem
  on `/join`); `AddExpenseFab` sits at `bottom-[calc(var(--bottom-nav-space)+1rem)]
  right-4` on phones. Icons added: `ReceiptIcon`, `ChartIcon`, `TagIcon`;
  these and `UsersIcon` take an optional `className`. Verified by
  lint/build and by reading the compiled CSS only — **not seen in a
  browser** (signed-in pages need a Google session). To check on a phone:
  last row and FAB clear the bar, and whether Android Chrome lifts the bar
  above the keyboard while an inline form has focus (if ugly: hide the
  bar while an input is focused).

- **Migration 014 — atomic save + edit conflicts** applied 2026-10-05
  (verified first in a rolled-back `db query` run of the migration + a
  17-case DO block; the client switched to it 2026-10-05, see "Atomic
  save client" below). `public.save_expense(_expense jsonb,
  _payers jsonb, _splits jsonb, _expected_updated_at timestamptz) returns
  public.expenses`, **SECURITY INVOKER** (every policy, `guard_expense_update`,
  the activity and deferred sum triggers apply as they do to direct
  writes; EXECUTE to `authenticated` only). `_expense` = `{id?, user_id,
  group_id, category_id, amount_minor_units, currency, expense_date,
  description}` (all keys required, `id` minted if absent); `_payers` /
  `_splits` = `[{user_id, amount_minor_units}]`, empty = one payer / not
  split. Null `_expected_updated_at` = create. Edit: `select … for update`
  (RLS applies the UPDATE policy's USING to it, so a non-editor finds no
  row) then the version check, then delete splits → delete payers →
  update → insert payers → insert splits; the UPDATE always runs so
  `updated_at` always moves (a split-only edit used to leave it
  untouched). Errors are user-facing with **PostgREST `PTnnn` SQLSTATEs**
  (passed to the client as `error.code`, and mapped to that HTTP status):
  `PT409` = "Arihant Jain changed this expense while you were editing."
  (last editor from `group_activity`, display name → email; "You changed
  this expense elsewhere…" when it was the caller; "This expense was
  changed…" with no trail, e.g. personal) / "This expense was deleted
  while you were editing." (also what an outsider gets); `PT403` = "You
  can no longer edit this expense." (visible but not editable, e.g.
  `parties` policy); `PT401` = no JWT. A sum mismatch fails the whole
  save at PostgREST's commit and nothing persists. **Activity-trail merge
  rule unchanged** in one transaction (`now()` fixed, `clock_timestamp()`
  strict, window trivially met): an edit is one entry with e.g.
  `amount + split`, an unchanged re-save logs nothing but still bumps
  `updated_at`. **The 004/008 "refuse a group change while rows exist"
  rule had to go**: in one transaction the rows inserted after the update
  are there at commit, so it refused every atomic move into a group.
  `check_expense_matches_splits` / `_payers` now require, on a group
  change, every split/payer user to be a member of the *new* group
  ("Everyone who shares / paid this expense must be a member of the group
  it moves to."); rows on a personal expense are still refused by the
  asserts. `settlements.updated_at` (not null, backfilled = `created_at`,
  `settlements_set_updated_at` BEFORE UPDATE via `set_updated_at`;
  readable through the table SELECT grant, not in 010's column-level
  UPDATE grant so only the trigger writes it — a client write is 42501).
  Types regenerated (`save_expense` typed as returning an `expenses` row;
  `Tables<"settlements">` gains `updated_at`). Test-side lesson: to age a
  row's `updated_at` in a verification run, disable the `set_updated_at`
  trigger around the update — a plain update as postgres is overridden
  by it, and inside one transaction `now()` never moves.

- **Atomic save client + currency picker** (2026-10-05; typecheck, lint
  and build only — **not seen in a browser**, signed-in pages need a
  Google session). `ExpenseForm` saves with one
  `supabase.rpc("save_expense", { _expense, _payers, _splits,
  _expected_updated_at: expense?.updated_at })` (undefined on create is
  dropped by JSON.stringify → null → create path; the id is still minted
  client-side, once per submit, since a failed create persists nothing);
  the inline "+ New group…" insert stays a separate request before it and
  still re-targets the form at the new group if the save then fails.
  Gone: `savedExpenseId`, `rowsDirty`, `sameAmounts`, the clear/insert
  sequencing and the half-saved error copy. On `error.code === "PT409"`
  the form stays open with the typed input, the message ("Arihant changed
  this expense while you were editing.") renders in the footer's
  `role="alert"` slot with "Your changes are kept here until you reload"
  and a **"Load latest version"** button → `onReload`; `ExpenseItem`
  implements it as `startTransition(() => { router.refresh();
  setFormVersion(v => v + 1) })` with the form keyed on `formVersion`, so
  the remount and the fresh `expense` prop land in one commit and the
  button reads "Loading…" meanwhile (`reloading` prop). **Deliberately
  not keyed on `expense.updated_at`**: the background refreshes (resume,
  navigation) would remount a form someone is typing in. A deleted
  expense's reload simply removes the row (and the screen with it).
  `PT403` and everything else is a plain inline error. `SettleUpForm`
  edit adds `.eq("updated_at", settlement.updated_at)`; zero rows → one
  `select updated_at` read tells deleted / changed ("Cancel and open it
  again…") / not permitted apart, then `router.refresh()` so the row
  behind the inline form is current. **The `PTnnn` → `error.code`
  propagation is still assumed from PostgREST docs, not yet observed from
  the browser.** **Currency picker**: `CURRENCIES` (13 codes + fixed
  English names, INR first) in `packages/shared/src/money.ts`; the
  Amount field is now input + a code-only `<select aria-label="Currency">`
  in the same grid cell (`fieldClasses` = `inputClasses` without
  `mt-1.5 block w-full`, since Tailwind v4 does not reliably let a later
  `mt-0` override); an expense whose saved code is not in the list is
  prepended so the select can show it. The RPC always writes `currency`,
  so editing can change it (balances are per currency already; the trail
  already logs a `currency` change). New expenses default to the **last
  currency saved in this browser** (`localStorage`
  `pocketpirate:last-currency`, read in a state initialiser — safe only
  because the form never server-renders; guarded with try/catch) else
  `DEFAULT_CURRENCY`; the profile-level preference stays in the backlog.
  Typed amounts are kept as strings across a currency switch, so "12.50"
  under JPY just fails the live validation until fixed.

- **Group spending: paid / share per member** (2026-10-14; helper checked
  in Node, layout confirmed by the user on a phone the same day). From group
  feedback: members wanted, out of the group's total, their **share** (sum
  of their split shares) and what they **paid** out of pocket, not just the
  net. `packages/shared/src/spending.ts`: `groupSpending(expenses)` →
  `{ byMember: Map<userId, SpendingEntry[]>, totals }` (`SpendingEntry` =
  `{currency, paid, share}`, one per currency, members on no expense
  absent) and `sumSpending(lists)`. Rules (decided with the user): payers
  from `expensePayers` (multi-payer rows honoured); shares from
  `expense_splits`; an **un-split group expense counts as the payer's own**
  (paid = share = their amount), so Σ paid = Σ share = the Activity
  header's total; **recorded payments are excluded** (not spending), so
  paid − share = the net balance only until someone settles up.
  `groupLedger` is untouched (balances still ignore un-split expenses).
  UI: `MemberItem` (prop `spending`) renders a **labelled figures strip
  on its own full-width line** under the name/email line — PAID / SHARE /
  BALANCE (balance cell only while the group has anything split or paid;
  green +, red −, "Settled up" muted; one `<dl>` per currency with the
  code suffixed to the labels when there are several; nothing when the
  member has no spending and no balance). The strip replaced the
  right-hand balance column at every width (2026-10-14, phone screenshot:
  a comma sentence beside the balance column truncated to "Paid
  ₹43,131.00, sh…"); from `sm` it is indented `pl-13` (avatar + gap) to
  sit under the name. `MembersDialog` (props `spending`,
  `formerSpending`) adds "Paid and share count expenses only, not recorded
  payments." to its intro and, under the list, one "Former members: paid …,
  share …" line when people who left still carry spending (keeps the sums
  honest); the group page's Activity header gains "Your share ₹3,000, you
  paid ₹4,500" for the viewer when non-zero. All-time, no date filter.
  Verified the helper via a throwaway `.mjs` (dinner 900 split 3 + taxi
  300 un-split → A 1200/600, B 0/300, sums reconcile; multi-payer split and
  un-split; two currencies; former-member bucket; empty input).

- **Migration 015 — TEMPORARY: owners record payments between others**
  applied 2026-10-14 (verified first in a rolled-back `db query` run of the
  migration + a 9-case DO block: owner records Alice → Bob, `created_by`
  spoof / non-party member / non-member party / outsider all 42501, party
  insert unchanged, a co-owner may record too, the row is visible to a
  member, the trail logs the owner as actor). Replaces 006's
  `settlements_insert_party_member` with
  `settlements_insert_party_or_owner_members`: `created_by` = caller AND
  (caller is a party OR `private.is_group_owner(group_id, caller)`) AND
  both parties current members. UPDATE/DELETE (migration 012) are
  untouched, so under the `parties` edit policy an owner who is not a
  party cannot correct a payment they recorded — the two parties can.
  **Meant to be reverted** once a request/confirm settlement flow exists:
  drop the policy and recreate 006's predicate (the migration header has
  the recipe). UI: `DebtItem` takes `canRecordForOthers` (the group page
  passes `isOwner`); an owner sees "Record payment" on "Between other
  members" rows (hint reads "… · as owner you can record their payment")
  and `SettleUpForm` shows "Alice paid Bob". Typecheck/lint/build only —
  not seen in a browser.

- **Public landing + privacy pages** (2026-12-18; build, lint and a
  curl + headless-Chromium check at 375px in both themes against `next
  start`, signed out only — **the signed-in `/` was not opened**).
  **Signed-out routing moved into the middleware**
  (`lib/supabase/middleware.ts`, after `getClaims()`): `/` is
  **rewritten** to `/welcome` (static landing, URL stays `/`), any
  non-public path is **307'd to `/login?next=<path+query>`** (RSC
  requests too), and a direct hit on `/welcome` 307s to `/`. Public paths
  are an **allow-list** (`PUBLIC_PATHS`: `/login`, `/callback`,
  `/offline`, `/privacy`, `/robots.txt`, `/sitemap.xml`, plus
  `/.well-known/` and dev `/__nextjs*`) — **a new public route must be
  added there or it redirects to login**. Redirects and the rewrite carry
  Supabase's rotated cookies + no-store headers (`copySession`). Pages
  keep their own `getClaims()` redirect as a second line of defence.
  **The root `loading.tsx` moved with `/`'s page into `app/(home)/`**:
  at the root it wrapped every route, so even *static* pages (landing,
  privacy, `/offline`) shipped the "Expenses" skeleton — app header and
  Sign out button included — with the real content in a hidden div
  swapped in by script; now no public page has a skeleton, swap or
  `<meta refresh>`. Rule: **never put `loading.tsx` at the app root**.
  `components/public-page.tsx`: `PublicPage` (wordmark + Sign in header,
  no tabs/bottom bar, so no `--bottom-nav-space` padding), `PublicFooter`
  (© · Privacy policy · contact) and `CONTACT_EMAIL` =
  `support@pocketpirate.com` (**not receiving mail yet**, see item 3).
  Landing (`app/welcome/page.tsx`): headline, "Get started with Google" →
  `/login`, five feature cards, a data line linking the policy;
  `title.absolute`, canonical `/`, Open Graph text (no image yet).
  `/privacy`: what is collected (Google name/email/picture, entered data,
  group change history), use (no ads/analytics/selling, Google API
  Limited Use statement), who sees what (personal = you; co-members see
  name/email/picture and all group records; invite-link holders see
  group name/count/inviter name), processors (Supabase Mumbai, Vercel,
  Google), cookies/localStorage/service worker, deletion by email (no
  in-app account deletion — ties to the "deleted profiles vs. splits"
  backlog item), under-18s, changes. **Keep it true to the code**: a step
  that collects something new updates the page and `LAST_UPDATED`.
  `/login` gained a privacy-policy line under the card. Root layout sets
  `metadataBase: https://pocketpirate.com` (previews point canonicals at
  production). `BanknoteIcon` takes `className`. Not done: `robots.ts` /
  `sitemap.ts` (both 404 today, allowed through the middleware), an OG
  image, sign-out still lands on `/login` rather than the landing.

Not yet built (immediate next steps):
0. **Feedback plan, remaining steps** (approved 2026-09-19; one step per
   session, full text in `~/.claude/plans/ok-before-we-cryptic-lollipop.md`):
   (2) done 2026-09-20 — `/stats` sends the categories query before the
   serial 1000-row expense loop and awaits it after. **A Supabase query
   builder is lazy: the request is only sent on `await` / `.then()`**
   (checked in postgrest-js `PostgrestBuilder.then`), so "start now,
   await later" needs an explicit `.then((r) => r)`; a bare builder in a
   variable does nothing until awaited. (3) done 2026-09-20, **untested in a browser** — **instant tabs via
   Next's own router cache, not a hand-built cache**: `prefetch={true}`
   on the four tab links (`NavTabs`) +
   `experimental.staleTimes.static: 300` (`next.config.ts`) +
   `components/refresh-on-resume.tsx` in the root layout
   (`router.refresh()` when the page was hidden ≥ 30 s; skipped while
   `navigator.onLine` is false, since a refresh that cannot reach the
   server would land on `/offline` and take an open form with it). This
   relaxes `sw.js`'s "never show a stale balance" stance for the router
   cache only; the worker still caches no HTML or RSC. **Every mutation
   must keep calling `router.refresh()`** — it is now also what
   invalidates the other tabs. Each refresh re-prefetches the other
   three tabs (incl. the stats paging loop); if that is heavy before the
   `bom1` move, drop `prefetch` on `/stats`. To verify signed in against
   `next start` or production (dev never prefetches): landing fires full
   RSC prefetches for the other tabs, a tab tap makes no request and
   shows no skeleton, adding an expense re-fires them and Stats shows
   it, sign-out → another account shows none of the first user's data.
   Verified in next 16.2.10 source: `router.refresh()` bumps a global
   segment-cache version (drops every prefetched route) and re-pings
   visible links, so the existing refresh calls are already the
   invalidation. Trade-off to accept: another member's change can be up
   to 5 min stale on a tab switch; test against `next start` (prefetch is
   production-only). (3b) done 2026-09-20, **untested in a browser** — **show cached,
   then refresh**: `components/refresh-on-navigate.tsx` (root layout)
   calls `router.refresh()` inside `useTransition` when the pathname
   changes to one of `PREFETCHED_PATHS` (exported from `nav-tabs.tsx`:
   `/`, `/groups`, `/categories`), at most once per 60 s
   (`lib/last-refresh.ts`, a module clock shared with `RefreshOnResume`,
   starting at page load; saves do not stamp it) and never offline; a
   bottom-centre "Updating…" pill (`role="status"`, above the tab bar)
   shows while it is pending. Other pages are skipped because the server
   has just rendered them for that navigation. **Stats no longer
   full-prefetches** (`NAV[].prefetch`, `null` = Next's default) — its
   paging loop would re-run after every refresh. **Why not "refetch only
   the tapped tab"**: the client router's only call is `router.refresh()`,
   which is all-or-nothing (drops every prefetched page, re-pings every
   visible prefetching link); per-tab cache ages need a client data layer
   (Phase 3 backlog below). To verify signed in on production: tab tap
   shows content at once, one `?_rsc=` refresh follows with the pill, a
   second tap within 60 s makes no request, an open inline form survives.
   (3c) done 2026-09-21, **untested in a browser** — **revisited pages
   open from cache** (feedback: leaving Goa Trip for the group list and
   re-entering showed the skeleton every time): `staleTimes.dynamic: 300`
   (default 0) keeps any *opened* dynamic page (a group, Stats) in the
   router cache for 5 min; checked in 16.2.10 source — regular
   navigations read it (`segment-cache/bfcache.js`,
   `readFromBFCacheDuringRegularNavigation`) and `router.refresh()`
   clears it, so own saves stay safe. `RefreshOnNavigate` no longer uses
   only the fixed tab list: it keeps a `Map` of URL → last opened and
   treats a page as served from cache when it is a prefetched tab **or
   was opened within `CACHE_MS` (300 000, keep equal to `staleTimes`)**,
   then does the same throttled background refresh; the map is emptied
   on its own refresh. First open of a group in a session still shows the
   skeleton (full-prefetching group rows was rejected: one heavy render
   per visible group on every list visit and refresh). Known gap: the
   effect keys on `pathname`, so returning to an earlier *filter* on `/`
   (`/?group=…`, same pathname) can show that filtered list up to 5 min
   old with no background refresh; own changes are unaffected.
   (4) done 2026-09-20 — the body scroll lock in `useNativeDialog`
   (`components/native-dialog.ts`, moved from `modal.tsx` in step 5) is **reference-counted** (module counter
   `scrollLocks`; taken in the effect while `open`, released in its
   cleanup, `overflow` cleared only at zero), so closing a confirm dialog
   stacked over the members `Modal` or `ExpenseScreen` no longer unlocks
   the page behind the dialog still open. Nothing else may write
   `document.body.style.overflow`. **Nested dialog events** (bug seen
   2026-09-21: Cancel in the remove-member confirm also closed the
   members dialog): natively `close` / `cancel` do not bubble, but
   **React bubbles them through its tree** (only `scroll`/`scrollend`
   are target-only in react-dom 19.2.4), so a confirm dialog rendered
   inside a `Modal` fired the modal's `onClose` too. Every `<dialog>`
   handler (`Modal`, `ConfirmDialog`, `ExpenseScreen`) now returns early
   unless `isOwnDialogEvent(event)` (`native-dialog.ts`: `target ===
   currentTarget`); keep that on any new dialog handler, including the
   `onCancel` guards step 5 adds. (5) done 2026-09-21, **checked in headless Chromium on a fixture
   page, not on the signed-in app** — **unsaved-changes guard**
   (`components/unsaved-changes.tsx`): root-layout `UnsavedChangesProvider`
   renders the one shared `ConfirmDialog` ("Discard changes?" / "Keep
   editing" focused / "Discard changes") and adds `beforeunload` **only
   while something is dirty** (a permanent listener costs bfcache).
   Dirty forms live in **scopes**: the provider is the page scope, and
   `ExpenseScreen` / `Modal` wrap their content in a child scope
   (`useUnsavedScope` + `<UnsavedScope>`) that also reports upward — so
   closing a dialog asks only about the forms inside it (a dirty inline
   form elsewhere on the page does not make a clean dialog prompt) while
   a tab tap asks about everything. API: `useUnsavedChanges(dirty)` for a
   form (registers while dirty, unregisters on unmount so a save never
   prompts; returns `confirmDiscard(proceed)` for the form's own Cancel,
   judged on that form alone), `useGuard(scope?)` → `confirmLeave(proceed)`
   for whatever leaves (sign out in `AccountMenu`; Escape via `onCancel` +
   `preventDefault`, back arrow, backdrop and X in the two dialogs).
   `components/guarded-link.tsx` `GuardedLink` = `next/link` whose
   `onNavigate` only `preventDefault`s **when dirty** (then
   `router.push(href)` after the discard), so a clean tap still goes
   through Next's own navigation and `useLinkStatus` keeps working; its
   `onNavigate` prop takes no event and runs when the navigation really
   proceeds — `NavTabs` moved `setTapped` there, so a held-back tab is not
   highlighted. Used by the tabs, the wordmark, "← All groups" and the
   group list rows (**a server component may render it, but must not pass
   it `onNavigate`**). Dirty rules: `GroupForm` / `CategoryForm` /
   `SettleUpForm` = differs from initial, `AddMember` = email non-empty,
   `ExpenseForm` = a `touched` flag set by the `<form>`'s bubbling
   `onChange` (covers every native field, present and future) plus
   `changeSplitMode`. **The shared dialog is keyed per prompt**: Chromium
   fires a `<dialog>`'s `close` event on a later animation frame, so with
   one reused element the stale event from "Keep editing" could land after
   the next prompt opened and cancel it (seen in the headless run).
   `useNativeDialog` / `isOwnDialogEvent` moved from `modal.tsx` to
   **`components/native-dialog.ts`** to break the import cycle modal →
   unsaved-changes → confirm-dialog → modal (the scroll-lock and
   nested-event rules of step 4 now live there). Not covered: browser
   Back (step 6 handles the expense screen), programmatic `router.push`
   (only used after a save), and discarding via a link to the page you
   are already on (the form stays mounted with its input). To check on a
   phone: each inline form + a tab tap, the expense editor's back arrow,
   and that Chrome's "second Escape always closes" rule never leaves the
   prompt orphaned over a closed editor. (6) done 2026-09-21, **checked in headless
   Chromium + WebKit on a fixture page under dev strict mode (24 checks
   each), not on a phone** — **phone Back closes the expense screen**
   (`useBackToClose` in `components/expense-screen.tsx`): opening pushes
   one history entry **without a URL** (Next's patched `pushState` then
   copies its router state into it and dispatches nothing; the later
   `popstate` is a traverse to the URL + tree already shown, so neither
   the page nor the form remounts — verified). Back on a clean form
   closes; on a dirty form it asks through the screen's own scope
   (`scope.dirty` → `confirmLeave(onClose)`) and **restores the entry
   with `history.forward()`, not a fresh `pushState`** (a push with no
   tap before it is what Chrome's history-manipulation intervention
   punishes by skipping entries on the next Back). A UI close (arrow,
   Cancel, Save, Discard) removes the entry with one `history.back()`,
   deferred by a 0 ms timeout so a strict-mode effect re-run or an
   instant reopen reuses the entry instead of racing a pending
   traversal, and skipped when the URL has changed. Own traversals are
   counted in a module variable and counted off by **one permanent
   module-level `popstate` listener** — a per-screen listener is gone by
   the time the close's own `back()` event arrives, which left the
   counter stuck and swallowed the next real Back (caught by the test).
   **Nothing is stored in `history.state`**: `router.refresh()` rewrites
   the current entry's state (`preserveCustomHistoryState: false`), so a
   marker would vanish on every background refresh. On Android Chrome
   hands Back to the open `<dialog>` as `cancel` first (already guarded
   in step 5), so the `popstate` path is mainly iOS. Only `ExpenseScreen`
   does this; the members `Modal` and inline forms still lose to Back.
   To check on a phone: iOS edge-swipe and Android Back on a clean and a
   dirty editor, "Keep editing" then Back again, and that after a save
   one Back leaves the page (no leftover entry). (7) done 2026-10-05 (migration 014 + "Atomic save client" above;
   decided 2026-09-20: the second saver is rejected and shown the latest,
   never a silent overwrite). **Untested in a browser**: two sessions
   editing one expense should see the PT409 message and a working "Load
   latest version"; also check the currency select fits beside the amount
   at 375px. Backlog from this batch: an `(app)`
   route-group layout owning the header, `sessionStorage` drafts, and the
   **Phase 3 data layer — TanStack Query (per-key cache) + Supabase
   Realtime (per-group change signal) in `packages/shared` for web and
   mobile**, which replaces steps 3/3b and the `router.refresh()`
   invalidation when it lands.
1. **Test the 2026-09-09 batch on a phone** (nothing was exercised in a
   browser by the agent): edit another member's expense, the "Anyone can
   edit" switch, simplify debts as a non-owner, the activity trail lines,
   the full-screen editor, tab skeletons. Set the Vercel function region
   to `bom1` (dashboard).
2. Custom SMTP for auth emails (see backlog), then restore email+password
   sign-in. Account menu contents (theme switch + display-name editor).
3. **Google OAuth publish + brand verification** (manual, unblocked by
   the public pages built 2026-12-18). **Email Routing done 2026-12-18**:
   Cloudflare → Email Service → Email Routing enabled on the zone (3
   `route*.mx.cloudflare.net` MX + SPF TXT + `cf2024-1._domainkey` DKIM,
   added by Cloudflare, coexisting with the flattened apex CNAME — site
   re-checked 200), `support@pocketpirate.com` → the dedicated Gmail
   inbox `pocketpirate01@gmail.com` (verified destination; test mail
   arrived). Receive-only: replies go out from the Gmail address until an
   outgoing provider (custom SMTP item) allows "send as support@". That
   Gmail is the app's operations inbox; the developer's personal account
   stays owner of every dashboard (Google Cloud, Cloudflare, Supabase,
   Vercel, GitHub) and the new one is added beside it, never instead.
   Next: Google Auth Platform → Branding:
   privacy policy link `https://pocketpirate.com/privacy`, home page
   `https://pocketpirate.com`; Audience → Publish app; verify the domain
   in Search Console; request brand verification (logo only then).
   Have the privacy text read over before publishing — it is a draft
   written to match the code, not legal review.
4. **Small manual leftovers from the domain move** (none blocking):
   `hello@` alias if wanted (support@ is done, see item 3); reinstall the
   home-screen app from https://pocketpirate.com (the old install is
   bound to the vercel.app origin and keeps the old name/icon);
   register pocketpirate.app + .in; create the App Store Connect record
   (reserves the listing name); search IP India classes 9/36/42.
   Optional: rename the Vercel project `spendwise-web` (changes its
   vercel.app host → update the Supabase allow-list) and the Google
   Cloud project "SpendWise".

## Backlog (future — capture, don't build until scheduled)

- **Account menu contents**: a theme switch (System / Light / Dark) and a
  profile/display-name editor inside `AccountMenu`. Theme needs Tailwind's
  `dark:` variant moved from `prefers-color-scheme` to a `data-theme`
  attribute (`@custom-variant dark`) plus a persisted preference applied
  before hydration to avoid a flash.
- **Notifications** system (in-app; new table) — including on-behalf-expense
  notification events to group members. Phase 2-ish migration.
- **Location-based currency default** (app logic): if the user grants location,
  default their currency to the local one; else USD; also a preferred-currency
  setting in the profile.
- **Group reports & charts**: extend `/stats` with a group scope —
  per-person breakdown and spending over time (other members' categories
  are invisible under RLS, so category share needs a design decision) — a
  read/aggregation feature, no schema change needed. Also decide whether
  personal stats should include group expenses the user paid (or their
  split share); today they are excluded.
- **Deleted profiles vs. splits**: leaving with an open balance is now
  blocked (migration 007), but a profile delete still cascades through
  `group_members` (the guard lets cascades pass) and the participant's
  split rows (and, since migration 008, their payer rows), which the sum
  checks then reject. Decide what happens to a deleted profile's shares.
  Needed before any account-deletion feature.
- **Group activity feed** interleaving expenses and payments by date (the
  Splitwise group timeline), and a "Friends"-style cross-group view of
  what you owe each person overall.
- **Settle-up niceties**: "settle all" for one counterparty across
  currencies, and reminders/nudges (needs Notifications). Editing a
  payment is done (migration 010); changing its direction or currency is
  deliberately delete-and-re-record.
- **Personal stats vs. group spend**: decide whether `/stats` should count
  the user's split share of group expenses (today group expenses are
  excluded entirely).
- **Invite-link niceties**: multiple links per group / per-link expiry
  choice / "never expires" (today: one link, fixed 30 days, owner reset);
  a signed-out preview of the group name on `/login` (the preview RPC is
  `authenticated`-only on purpose); auto-join straight from `/join` after
  sign-up instead of a Join button.
- **Group ownership transfer**: the last-owner guard (migration 007) now
  means a sole owner can only delete the group, never hand it over. Add a
  `transfer_group_ownership` RPC (atomic demote+promote; there is no
  UPDATE grant/policy on `group_members` by design). Later migration.
- **Constrain `expenses.status` at insert** — a client can currently set
  `confirmed` directly. Only matters once Phase 2's approve/reject workflow
  exists.
- **Custom SMTP** for Supabase auth emails before production. Confirmed
  2026-09-04: the built-in mailer returns `over_email_send_rate_limit`
  ("email rate limit exceeded") after a few signups per hour project-wide,
  so creating more than one or two accounts in quick succession fails at
  `/signup`. Fix = Authentication → SMTP Settings (Resend / Brevo / Postmark
  free tier), then raise the limit under Authentication → Rate Limits.
  Meanwhile: create test users from the dashboard (Authentication → Users →
  Add user, "Auto Confirm User" — no email, signup trigger still seeds
  profile + categories), or temporarily disable "Confirm email" for local
  dev (re-enable before real users). Once SMTP works, **restore the
  email+password form** in `login-form.tsx` (removed 2026-09-09, Google
  only for now) and map that error code to a friendly message there.
- **Rename `middleware.ts` → `proxy.ts`** once Supabase docs adopt the Next 16.2
  convention (currently kept as middleware.ts to stay aligned with Supabase's
  published examples; harmless deprecation warning for now).

## Commands

```bash
pnpm install    # install workspace deps
pnpm dev        # run all apps (web at http://localhost:3000)
pnpm build      # build everything
pnpm lint       # lint everything

# Regenerate DB types after a schema/migration change:
pnpm supabase gen types typescript --linked > packages/shared/src/database.types.ts
```
