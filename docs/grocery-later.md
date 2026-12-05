# Grocery: planned later work

Design notes for Grocery work deliberately left out of v1 (decided 2026-12-05). Nothing here exists yet. When one of
these is built, move its rules into `CLAUDE.md` / `README.md` and delete its section here.

## 1. Link a finished trip to Finance
Goal: finishing a run can record its grand total as one expense row in Finance, so groceries do not have to be typed
twice.

- Trigger: an explicit action ("Record in Finance") on a done trip, not automatic on finish. The user picks the board
  and the category, remembered per device (or per user) for next time.
- Row created: `Transaction` in the chosen category, month = the trip's date, date = the trip's date, name = the store
  name (or "Groceries"), amount = `-grand_total`, `is_paid = true`, note with a link back (`grocery trip #<id>`).
- Model: a nullable `Trip.finance_transaction` (FK to `finance.Transaction`, `SET_NULL`), so the trip shows "Recorded"
  and a second press updates the same row instead of adding another. Editing the trip later (price, tax, discount) does
  not silently change Finance: the app offers "Update Finance row".
- Boundary: `CLAUDE.md` says the apps do not import each other's code. Options:
  1. A small bridge service in `grocery/services` that calls one public function of Finance (e.g.
     `finance.services.create_expense(user, category, date, name, amount, note)`), and relax the rule to "only through
     a service function, never models". Simplest.
  2. Keep apps independent: the client makes two calls (create the Finance row through the existing
     `POST finance/transactions/`, then `PATCH grocery/trips/{id}/` with its id). No backend coupling, but the link can
     break if the second call fails.
- Finance rules still apply: a flow category takes expenses only (fine: the row is negative); the category must belong
  to the same user.
- Open: one row per trip, or one per Finance category (split a trip across categories)? Start with one.

## 2. Sharing (household)
Goal: someone else (partner, family) sees and edits the same plans and runs.

- Today every grocery table is per user (`Trip.user`, `Item.user`, `Store.user`), and every query filters on it.
- Proposed model: a `Household` (name) with members (`HouseholdMember`: household, user, role owner/member). Trips,
  items and stores move from `user` to `household` (a personal household is created for each user, so single users keep
  working). Queries filter on "households the user belongs to".
- Master items and stores become shared per household: the unique constraint becomes `(household, name)`. Migration:
  create a household per existing user and move their rows.
- Invites: the owner adds a member by email; the email must also be in `ALLOWED_EMAILS` to sign in at all.
- Who did what: add `created_by` on trips and rows if it matters.
- Concurrency: two people shopping the same run at once. v1 has no live updates (refresh on resume and pull). A shared
  run would want live updates (Todo already has an SSE broker in memory: one backend process) or at least refresh after
  every write.
- Open: can a trip belong to one person but be shared read-only? Keep it simple: everything in a household is shared.

## 3. Offline runs and sync
Goal: a run keeps working with weak signal in the store.

- v1 is online only: every edit is an API call (30 s timeout).
- Option: keep the running trip in a local store on the phone (e.g. drift/SQLite or a JSON file), apply edits locally,
  queue them, and replay the queue when online. Needs client-generated ids (UUIDs) for rows created offline, and
  idempotent endpoints (replaying a create must not duplicate it).
- Conflicts are rare for one user; last write wins is enough until sharing exists.
- Photos taken offline are queued as files and uploaded later.

## 4. Bill lines instead of one tax and one discount
Today a trip has `tax` (added on top) and `discount`, and each row has its own `discount`. A more flexible model:
a list of bill lines per trip, each `{label, kind: discount | fee | tax | donation | rounding, amount (signed)}`, and
`grand_total = subtotal + sum(lines)`. It covers vouchers, points, payment promos, delivery and service fees (online
grocery), tax-exclusive stores, Alfamart change donations and rounding. Migration: turn existing `tax` / `discount`
into lines. Research behind this choice: `xzapp/docs/initiatives/20261205-grocery-feature.md` (Findings).

## 5. Enter the row total instead of the unit price
Rows already store `quantity`, `unit_price` and `total`. Add `price_input` (`unit_price` default, or `total`): in
`total` mode the user types the amount printed on the receipt and the server derives
`unit_price = total / quantity` (rounded to 2 decimals). History and estimates keep using `unit_price`. The app gets a
toggle in the row sheet.

## 6. Google Maps store picker
Goal: pick a store from a Google Maps search instead of typing it.

- Backend proxies Places API (New) Autocomplete (`POST https://places.googleapis.com/v1/places:autocomplete`) with
  OAuth from ADC (no API key): `input`, `includedPrimaryTypes` (`grocery_store`, `supermarket`, `convenience_store`,
  `market`, `hypermarket`), `includedRegionCodes: ["id"]`, optional `locationBias.circle`, one `sessionToken` per picker
  opening. New endpoint e.g. `GET grocery/places/?q=&session=`.
- Google's terms: only the `place_id` may be stored for good (Service Specific Terms §3); lat/lng at most 30 days
  (§15.3); no saving Google's business names or addresses (Terms of Service §3.2.3); no Places content on a
  non-Google map (§15.2, ToS §3.2.3(e)). So `Store` gains `google_place_id` (nullable, unique per user when set) and
  keeps the user's own `display_name`. Whether a label pre-filled from Google's name and then saved is allowed is a gray
  area: decide when building.
- "Open in Google Maps": `https://www.google.com/maps/search/?api=1&query=<label>&query_place_id=<place_id>`.
- GCP (owner): billing linked to the project, `gcloud services enable places.googleapis.com`, quota project on ADC
  (done by `scripts/gcloud-setup.sh`); budget alert and a daily quota cap recommended; grant
  `roles/serviceusage.serviceUsageConsumer` to the Cloud Run service account only if calls fail with a serviceusage
  permission error.
- Cost: Autocomplete Requests have 10,000 free calls a month (pricing since March 2025), far above one user's use.
- Map widget (optional): `google_maps_flutter` needs restricted API keys in the app (Android key: package + SHA-1,
  Maps SDK for Android only; web key: referrers, Maps JavaScript API only). Google's best practices suggest keeping
  client keys in a separate project from server-side usage. No macOS support (debug only: list + "Open in Google Maps").
  Android maps without a map ID are free without limit; web Dynamic Maps have 10,000 free loads a month.

## 7. OCR of price tags
Goal: photograph a shelf price tag and get the row's unit price filled in.

- The photo is a `TripItemPhoto` of that row, so the price lands on the right purchase.
- Options: Cloud Vision API text detection (OAuth via ADC, server side) plus a parser for Indonesian price tags
  (`Rp 32.900`, `/kg`, promo prices), or an LLM with vision returning `{unit_price, unit, promo_price}`. The server
  proposes, the user confirms in the row sheet.

## 8. Faster photo loading
Photos are served through the API (token check, bytes streamed from Cloud Storage). If that gets slow, switch to
short-lived V4 signed URLs: the Cloud Run service account needs `roles/iam.serviceAccountTokenCreator` on itself
(IAM `signBlob`, no key), and the bucket needs a CORS rule for the web app. Thumbnails generated on upload would also
help lists.
