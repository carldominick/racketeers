# Racketeers Badminton Club

Standalone Cloudflare deployment of the Racketeers application. Includes tournament setup, individual registrations and pairing, pools and knockout draws, umpire scoring, organizer PIN controls, schedules, projector views, and printable scorecards.

The homepage describes the connection while waiting for its first tournament response and offers a retry if that request fails. Registration status, dates and divisions appear after loading the current event.

Organizer editing starts after the private tournament snapshot loads. Retry sign-in if the desk reports that the organizer data could not be loaded. An ordinary save preserves the roster unless the organizer explicitly removes entries. Accepted transfers protect their billing scope when a registration is moved, unpaired or removed.

In Results, an automatic matchup can be provisional while earlier games await validation. True ladder byes advance without a score. The desk checks actual feeder results before dispatch. Assigning or starting a game locks its competitors and scoring rules. During Live, open **Prepare → Setup → Tie-break rules for upcoming games**, choose a division and stage, and save the rule for games awaiting assignment.

Organizer → Prepare → Registrations → Registration tools can download CSV or Excel during setup or play. Each billing scope reports its charge, confirmed allocations, remaining balance and overpayment on one row. The report lists accepted transfers with the chosen photo slots and allocation amounts, plus private evidence links when connected. The older reviewed amount is group-level information that may repeat across linked rows. Reports label stale or unavailable evidence and include historical allocations that need reconciliation.

The registrations page shows **Total registration fees**, **Amount still to collect**, and **Total validated payments** for all divisions or the selected division. The CSV includes a **Payment totals** row. Use **Print / Save PDF** under Registration tools for a printable payment report. Registration fees cover priced entries, and outstanding totals include only known balances. The report flags missing prices, manual confirmations and historical allocations that require review.

The organizer can enable personal umpire PINs, staffed court dispatch, team-confirmed results and dispute handling after the Cloudflare Worker credential secret is configured. Activation retires the shared umpire login and per-game PINs. Optional Soft Chimes cover new assignments on the personal umpire dashboard and finished games and court help requests on Game Day Desk. See [Umpire workflow, production setup and local review](docs/umpire-workflow.md).

On a staffed court, **Report no-show** lets the assigned umpire record an absent team before play. The present team gets the configured winning score against zero for each set needed to win. If both teams are absent, the game ends 0–0 with no winner.

## Dedicated court window and receipt review

Organizer → Run tournament → Game day desk → **Open court view** launches `/courts` separately. Keep the main desk open to assign courts while the display shows usage, reservations and available courts. Live Venue supports 12 courts in a four-by-three layout, selectable badminton courts, current players/scores, rotate/zoom/reset, and a 2D list. Player artwork shows illustrative positions, not tracking. Narrow screens start in 2D; unavailable WebGL falls back to it. Enter fullscreen hides its button; Escape exits. Light, Dark and Pure black follow the tournament theme.

Organizer credentials remain in the main window. A temporary random BroadcastChannel carries whitelisted display fields for pre-Live staff preview while that window remains open. Independently opened `/courts` uses public `/api/courts`, withholding courts until Live/Completed even when staff headers are supplied. Failed polling retains the last update with a reconnecting message. Assignments stay in the main desk.

Organizer → Prepare → Registrations → **Payment & shirt** shows **Payment review** when a screenshot is available. Select a screenshot to see the original beside payment source, date, reference and amount. **Read this screenshot** fills in suggested details that the organizer can edit. After matching the transfer in the receiving account, **Validate screenshot and confirm** saves the reviewed fields and counts the payment in one action. Tesseract.js runs locally with same-origin assets; the first reading downloads its engine and language files.

Receipt parsing recognizes GCash, Maya, MariBank, SeaBank, BPI and GoTyme names, common amount/reference labels, standalone currency amounts and month-name dates. **Receipt bank / app** means the issuer, not the receiving wallet. Missing or ambiguous issuers remain blank. Dates normalize to `YYYY-MM-DD`; ambiguous numeric dates such as `10/11/2026` require manual entry rather than guessing the locale. Reference digits and leading zeroes are never repaired or invented.

Each image first uses automatic layout detection. If any field is missing or confidence is low, the same worker makes one sparse-text retry, using a locally enlarged grayscale/contrast image when browser image APIs are available (including inversion for predominantly dark receipts). Canvas output is capped at 3000 pixels per side and six million pixels. Conflicting readings remain blank with a warning. This applies to individual and batch scans; it can take longer for difficult images. The original upload is unchanged. Representative text fixtures and synthetic image checks are not a guarantee for every bank app version; validate actual receipt examples before release.

BPI receipts can contain both a confirmation number and a transaction reference: the explicitly labelled transaction reference takes priority, with a notice about the separate confirmation number. Reference and date text on the same footer row are separated. Low-confidence reference characters are discarded even when the page confidence is high; a clear retry can recover them. No letter/digit substitutions are made. If the peso symbol is read as an ambiguous symbol in a labelled amount, the numeric amount is accompanied by a warning to confirm PHP currency.

Pending/processing receipts show a warning and never confirm payment. A negative wallet debit with a separate fee is not assumed to be the transferred amount. Missing visible dates or references remain blank; phone clocks and image metadata are not used to manufacture them.

Validated transfers are organizer-only. Each confirmation checks the selected image version and tournament revision and rejects a reference or identical screenshot already confirmed elsewhere. Replacing a screenshot invalidates an unsubmitted review and flags any existing confirmation whose evidence changed. The recorded transfer stays in the total until an organizer explicitly undoes it. Phase and organizer write permissions still apply.

### Read all registration screenshots

In **Organizer → Prepare → Registrations → Registration tools**, use **Read all payment screenshots**. It checks all divisions, reads each shared payment screenshot once, and skips registrations without an upload. Saved reviews are skipped unless their image changed; select **Also read screenshots with saved details** to reread them explicitly.

A single Tesseract.js worker processes images sequentially on this device, reusing its loaded English engine. Progress and **Stop reading** are shown. Completed readings remain available after stopping; **Read remaining payment screenshots** continues without replacing staged results. Keep the tab open: these readings stay in memory until saved. Clearing local results does not remove saved details or screenshots.

Open **Amount & reference** beneath each result, use **View screenshot for review**, correct any missing/uncertain fields and click **Save reviewed details**. Batch scanning never posts extracted values or changes payment confirmation automatically. Each explicit save retains the existing organizer authorization, screenshot-version and review-revision checks. A screenshot/review changed during scanning is discarded for rereading; a later change is rejected on save. Linked registration cards refresh the shared saved review without replacing unsaved edits. OCR is not a bank/payment verification service, and no external OCR service receives the image.

Private D1 table `payment_receipt_details` is created lazily after authorization, separately from tournament-state saves. Reviews are retained after screenshot removal but cannot be retrieved through this endpoint without a current authorized receipt. Reviewed fields are included in organizer CSV/XLSX exports; raw review rows remain excluded from tournament JSON and require a separate database backup. No new Cloudflare resource/binding is needed. Development checks never run remote migrations.

## Registration and organizer improvements

Mobile registration uses a compact event summary. Second entries require an explicit division, show a per-player entry summary, and offer a second tournament shirt or **No shirt**. Existing black-shirt selections remain readable and editable; black shirts are not offered for new choices. No-shirt entries retain their stored size for compatibility, skip size validation/fulfillment, and export as “No shirt.”

Setup includes a separate **Second entry without shirt** price and an optional public HTTPS organizer contact link. Unknown prices remain unknown; payment review gives one explanation and an expandable breakdown. Known totals remain itemized. Players can copy the payment account and save an available payment image. These controls do not confirm payment.

Approved prices for the current event are below. They are configured in the disposable preview; this source change does not overwrite live tournament settings. Enter `0` for the included tournament-shirt surcharge. Eligibility text and the organizer contact link still need organizer-approved content.

| Per person | Level D/E | Other divisions |
| --- | ---: | ---: |
| First entry, tournament shirt included | PHP 1,500 | PHP 950 |
| Second entry with tournament shirt | PHP 1,200 | PHP 950 |
| Second entry without shirt | PHP 1,200 | PHP 800 |

Game Day places next-game recommendations on available courts. **Print all games** includes every game in schedule order and defaults to four compact cards per Letter sheet. Choose **2 · Large** for the existing half-sheet format. Results offers the same bulk options; individual cards still print in the larger layout. Previous results remain separate from physical availability. Compact checks and expandable court updates occupy page space instead of covering controls. Infrequent actions are under **More**; result/queue/assignment jumps move keyboard focus to their destination. Existing dispatch eligibility, rotation, validation, confirmations and authorization remain in effect.

For local review, run one preview with `$env:RACKETEERS_PREVIEW_REGISTRATION = '1'` for registration and a second with that variable set to `'0'` for the live Game Day fixture. For example, use ports 5180 and 5181 with `npm run dev -- --host 127.0.0.1 --port <port> --strictPort`. All preview payment details and records are disposable. The preview still mocks staff access and is not production authorization evidence.

New public registrations require an explicit division and shirt-size choice. Organizer Setup supports short division eligibility hints and per-player prices for first/additional entries, tournament shirts and black shirts. Leave an unknown price blank; enter `0` for an included/free item. Review & payment shows an itemized total only when every applicable price is configured. It uses current prices for the displayed entries, not historical invoices, and does not deduct previous payments. Changing divisions retains player details; the named second-entry owner and same/different-partner choices remain explicit. The left event sidebar and rules/waiver links remain available.

The **Payment review desk** groups linked players and flags missing screenshots, incomplete reviews, amount differences and unpaid entries. Pending, date and duplicate flags from previously saved reviews remain available. Refresh checks saved metadata. Each group opens the same per-screenshot confirmation panel as the player card. The batch OCR reader still stages suggested fields from the primary screenshot of each group.

In **Prepare → Setup → Registration deadline**, enter the closing date and time in Philippine time, then select **Apply deadline**. The public registration sidebar shows the deadline and countdown. New public entries, including second entries, close automatically at the deadline. PIN-based edits and payment uploads for existing entries stay available during the Registration phase. To return to manual closure, select **Clear date**, then **Apply deadline**.

**Prepare → Registrations** groups partners by division and shows each player's payment and shirt status. Search by either partner's name or filter by division, payment or shirt pickup. Select a player for **Payment & shirt** or **Player & pairing**. The details sit beside the roster on larger screens and open as a drawer on smaller screens. Find exports, receipt review, batch OCR and reset controls under **Registration tools**. Payment instructions and the QR image are in **Setup**.

**Prepare → Draw** shows pools and group matchups together. **Championship** shows the bracket and opens details for the selected matchup, including manual assignment where enabled. The selected division carries between the two Prepare views. **User management** offers separate Accounts and Audit history views.

During Setup or Registration, select a division under **Prepare → Setup** or **Draw** and use **Move up** or **Move down**. The saved order appears in registration and organizer selectors. Existing match IDs, scores, schedules and game numbers are preserved.

If the receipt service is unavailable, the exported roster and ledger figures remain available from the loaded snapshot and the report marks missing metadata. Expired access requires signing in again for the private evidence links. Use XLSX for reference numbers with leading zeroes, or import CSV reference columns as text.

Organizer saves pause on a revision conflict, preserve the unsaved draft and show the affected sections. Download that private draft if needed, then load the latest tournament and reapply the intended edits. The client does not automatically retry a stale snapshot at the newer revision. Other editing controls are paused during conflict review; ordinary network failures retain the draft and retry. Unsaved state is in memory, with a leave-page warning.

Bracket regeneration previews its impact and requires a current recovery download and typed confirmation. To rebuild after games were assigned or played, use **Reset all games** in Setup, switch to Registration or Setup, then download a fresh backup in **Review bracket regeneration**. The backup retains the umpire history for games the new draw replaces. Game Day includes a desk checklist for outstanding validation, holds, no-show results, reservations and connection state.

During Live, **Prepare → Setup → Single round robin** can add missing pairings within existing groups. It downloads a revision-matched recovery backup and appends the new games unscheduled. Existing game records and numbers stay in place. Duplicate pairings, unresolved pools, and already-assigned championship games block the conversion.

Game Day tolerates isolated refresh failures and spaces out retries if they continue. Account managers can add a new organizer admin in **Prepare → User management → Accounts** and share the generated initial password privately.

Setup also offers a private tournament-state recovery download. Full recovery requires separate database tables and R2 objects: see [Backup and recovery](docs/backup-recovery.md). No automatic production restore is provided.

**Prepare → Setup → Reset all games** clears scores, results, holds, forfeitures, and game court assignments. Download and save the current recovery backup, then type `RESET GAMES`. Select **Switch to Registration after resetting** to do both in one save. Scheduled times, registrations, group matchups, and manual championship matchups are preserved. Automatic championship places recalculate from the reset results. If the reply is interrupted, the desk checks whether the reset committed. When confirmation is unavailable, reload and check Game Day before starting another reset.

Development/build scripts prepare ignored `public/ocr/` assets from locked npm dependencies. Run `npm ci` first. For the disposable 12-court and synthetic receipt fixture, set PowerShell `$env:RACKETEERS_PREVIEW_COURTS = '1'`, then run `npm run dev -- --host 127.0.0.1`. Open `http://127.0.0.1:5173/?role=organizer`. The fixture starts Live; switch Setup to Registration to exercise receipt review. Data disappears on preview restart. This does not test production authentication. Verification is recorded in `design-qa.md` and `outputs/court-ocr-verification.md`.

## Deploy from the connected GitHub repository

The existing deployment already has D1 and R2 bindings in `wrangler.json`. Preserve those resources when continuing development; creating a new database starts a separate tournament. The setup instructions below apply only to a separately authorized new deployment.

Pushing or merging to `main` runs `.github/workflows/deploy-cloudflare.yml` and deploys automatically, including documentation-only changes. Its tests/build steps omit lint and built-Worker rendering and bypass the `npm run deploy` preflight. Complete the [development workflow](docs/development-workflow.md) checks and obtain explicit release authorization before deployment.

1. In Cloudflare, create a D1 database named `racketeers-db`.
2. Copy its database ID into `wrangler.json`, replacing the placeholder `database_id`. Keep the binding name `DB`.
3. In Workers & Pages, connect this repository with these settings:
   - Worker name: `racketeers`
   - Production branch: `main`
   - Root directory: repository root
   - Build command: `npm run build`
   - Deploy command: `npm run deploy`
   - Node version: 22.16.0 or newer (Node 24 is also supported).
4. After the Worker is created, go to its Settings → Variables and Secrets. Add a **secret** named `INITIAL_ORGANIZER_PIN`, with a private 4–10 digit PIN. Save/deploy the setting before opening the application.
5. Open the Worker URL and unlock organizer access using that PIN. The application creates its tournament table and initial state on first use. The PIN can subsequently be changed inside the app; changing the secret does not replace a PIN already stored in the database.

The deploy command deliberately refuses deployment while the database ID is still the placeholder. The first API request will fail until the initial PIN secret is configured; this prevents creating a public instance with a known default PIN. Never put PINs, API tokens, or tournament exports into this repository.

## Existing tournament data

This repository contains source code only. It does not include current player records, registration PINs, payment details, or scores from the existing site. A new D1 database begins with a new tournament. Keep using the existing site until a separate data migration has been completed and verified. Do not enter the same event independently on both sites.

## Local development and checks

Follow [Development workflow](docs/development-workflow.md) for branch setup, Issue/spec handoffs, verification and release boundaries.

The locked runtime uses Vinext 1.3.0, React/React DOM/RSC 19.3.1 and `@vitejs/plugin-rsc` 0.5.37. The existing Cloudflare Worker entry and bindings are retained. Client assets now use `/_next/static/`; both `/_next/image` and the legacy `/_vinext/image` are supported. Without an Images binding, image requests return the original file. The interface uses its existing Arial stack; unused Geist downloads and tracked generated font caches have been removed.

Built-Worker checks use pinned Miniflare 4.20260730.0 with real local workerd, synthetic credentials and disposable D1. The test reads built static files locally and does not load production resource identifiers or connect to remote storage. It verifies pages/assets and actual registration requests. Plain Node cannot import this build's `cloudflare:workers` module. The older Miniflare transitively supplied by Wrangler cannot run the configured August compatibility date; this dedicated test dependency preserves that date and the existing deployment configuration.

The header starts **Connecting…**, then shows **Synced** after a valid server response. HTTP errors and a 10-second refresh timeout show **Offline**. An overdue confirmed update shows **Update delayed**, using the current role's polling interval. Successful saves also confirm the timestamp. This indicator does not add durable offline storage or change score retry behavior.

Public registration has separate per-network limits over 15 minutes: 300 successful submission requests and 1,200 attempts. One request may contain multiple linked player records. Failed validation, conflicts and locked-phase responses return their reserved success slot; they still count toward the attempt ceiling. Verified organizer registration bypasses these public quotas, with a fresh authorization check in the registration handler. Invalid organizer headers return 401 rather than falling back to public creation. Existing failed-credential protection remains separate at 15 failures per network/window, including second-entry PIN checks. Its precheck is not a strict ceiling for simultaneous credential attempts; this change is not a replacement for stronger organizer authentication.

```sh
npm ci
npm test
npm run lint
npm run build
npm run test:render
```

`npm run dev` runs an isolated in-memory UI preview with mocked staff access and payment capabilities. For the actual Worker with local D1 bindings, use `npm run dev:worker` and keep any local `.dev.vars` ignored. Neither mode is evidence that production authorization has been tested.

## Architecture

React and TypeScript, with Vinext/Vite on Cloudflare Workers and D1. The `DB` binding stores the tournament state. Wrangler deploys the generated Vite Worker configuration and static assets. No ChatGPT sign-in or ChatGPT hosting metadata is required.

Cloudflare documentation:
- https://developers.cloudflare.com/workers/vite-plugin/get-started/
- https://developers.cloudflare.com/d1/get-started/
- https://developers.cloudflare.com/workers/configuration/secrets/

## Payment screenshots (optional)

Players can select up to four payment screenshots during registration or add/replace photos later with their registration PIN while registration is open. The four-photo allowance is shared by linked players and entries in a payment group. Organizers can open and read each photo from Registrations. Signed export links show a gallery when multiple photos exist. Legacy reciprocal pairs and individual registrations remain supported. Uploading or reading a proof leaves payment status unchanged.

Each PNG/JPG/WebP input is limited to 2 MB and converted in the browser to a PNG (maximum 2000 pixels on the longest side), also capped at 2 MB. The primary private key remains `payments/groups/<paymentGroupId>/<paymentGroupId>.png`; extra photos use `<primary-key>/photos/2.png` through `4.png`. Legacy pair and individual primary keys remain readable. Uploads run sequentially; if some fail, check saved photos before retrying. Receipts require owner/organizer authorization or a time-limited signed export link; no public bucket URL is used. Screenshot storage is separate from tournament JSON saves to avoid sync conflicts.

### Enable storage

The existing `PAYMENT_PROOFS` binding already names `racketeers-payments`. Do not recreate the bucket or replace the binding as part of local setup. The following instructions are for a separately authorized new deployment.

1. Enable Cloudflare R2 under Storage & databases → R2. Standard storage includes a free monthly allowance; billing setup is required and excess usage is billable. See https://developers.cloudflare.com/r2/pricing/.
2. Create a **private Standard** bucket named `racketeers-payments`. Leave public access disabled.
3. Add this top-level property to `wrangler.json`, commit, and redeploy:

```json
"r2_buckets": [
  { "binding": "PAYMENT_PROOFS", "bucket_name": "racketeers-payments" }
]
```

Create the bucket before committing the binding. Until it is connected, registration continues to work and upload controls show that storage is unavailable. No API keys are needed in the browser or repository. Do not enable public access on the bucket.

After activation, verify a disposable registration upload, organizer preview, and PIN-based replacement. Automated API tests use isolated mock storage; they do not write to the production database or R2 bucket.

Removing a registration blocks its file from being retrieved through the application. Files remain in the private bucket until the organizer removes them there; tournament JSON export/import does not include screenshots.

### Organizer payment instructions and confirmation

The organizer Registration tab includes Player payment details: bank/provider, account number (stored as text to preserve leading zeroes), account holder, and instructions. These fields are stored in a separate D1 table and can be saved even before R2 is enabled. An optional QR/payment image is uploaded to the same private R2 bucket at `payment-instructions/qr.png` and served publicly through the payment-settings endpoint so registrants can see it. Receipt screenshots remain PIN-protected.

The review shows **Amount due**, **Total confirmed** and **Balance due**. Amount due uses configured fees at the first confirmation for each entry; when fees are incomplete the organizer can enter the agreed amount due. Split transfers across covered entries when a group shares receipts between divisions. Confirming or undoing a transfer updates the balance and both partners in the player list in one save. Payments marked paid before this workflow keep their status and can be reconciled against individual transfers. Manual confirmation remains available for entries without a recorded receipt transfer.

New registration IDs use REG followed by a cryptographically generated UUID with no separators (35 alphanumeric characters). Public registration ignores supplied IDs and generates them on the server, checks current registration collisions, and retains the same ID during PIN-authorized edits. IDs are references, not passwords: matching registration PIN authorization is required for private receipts. Existing IDs are retained so existing pairings and screenshots continue working. Both receipt and QR uploads are capped at 2 MiB on the client and server, including images converted to PNG.

## Registration and page access

- The site opens Registration without a mandatory PIN prompt. Open **Staff access** and choose **Organizer** or **Umpire**. The current organizer PIN can open User management before activation. After activation, organizers use their individual username and password. Umpires enter a personal PIN when personal access is enabled, or the shared staff PIN followed by the match PIN. See [Organizer accounts](docs/organizer-accounts.md).
- Set the shared umpire page PIN in Organizer → Setup → Umpire page access (8–10 digits, different from the organizer PIN). Rotating it immediately rejects the previous PIN on scoring APIs. Individual match PINs are still required.
- Registration has three steps: **Division & players → Entries & shirts → Review & payment**. Choose a division using the selection buttons and enter the participating players on the same first page. The event details, Tournament rules & regulations, and Disclaimer & waiver remain in the left sidebar on desktop and above the form on smaller screens throughout the flow.
- Every participating player needs a full name, club/group, Facebook profile link and phone/mobile number. Changing division preserves entered player details, including Player 2. Singles hides partner fields and excludes them from submission; switching back restores the partner draft. Shirt sizes are selected on the second step.
- **Add a second entry (optional)** on Entries & shirts keeps the first entry unchanged. First choose **Who is entering again?** using either original player's name, then select the division and **Same partner** or **Different partner** for doubles/team entries. Same partner means the other player from the first entry, including when Player 2 is entering again. Both choices start unselected; the selected player and valid required details are needed to continue. Switching between players preserves their separate second-entry drafts and shirt choices. Singles offers only the participating player and does not submit hidden partner fields. Second-entry shirts can be black or a second tournament shirt.
- Each player can have at most two linked entries. Entries submitted together share one private edit PIN and payment proof. After saving, or reopening a registration with its PIN, Add second entry can create a later entry for either eligible player; that new entry receives its own PIN while retaining the shared player identity and payment group.
- Organizer Add Player opens the same registration form. New or duplicated divisions do not create player records. Legacy placeholder entries without registration IDs are not recovered as registrations.
- Registration, access, and UI tests use isolated in-memory fixtures and never modify the production database.


## Clubhouse Clarity design preview

### Organizer practice mode

Organizer → Prepare → Setup → **Open organizer demo** opens a practice tab. Sign in with an organizer account that can edit the tournament, then leave the demo PIN field blank. Installations without named accounts use the current organizer PIN. The demo has five fictional divisions, a twelve-court schedule, sample receipts, and two personal umpire consoles. It supports the in-tab Court view and Projector. Changes reset on reload, exit or 30-minute expiry. See [Demo mode](docs/demo-mode.md) for the practice PINs and workflows.

The November UI polish retains the navy/lime palette and themes, with lighter action labels, sentence-case status badges, consistent registration progress spacing and 48px registration fields. Live scores retain their existing sizes; surrounding score cards use quieter borders without decorative rings. Print layout and projector scaling are unchanged.

`npm run dev` opens an isolated frontend preview using the production UI components and demo tournament data. Demo submissions and payment storage stay in memory; production storage and staff access are not connected. `npm run dev:worker` starts the actual Cloudflare/Vinext development runtime using local bindings. `npm run build` and `npm run deploy` still build and deploy the production Worker and its real APIs.

For a local court handoff, assign a game from `/?role=organizer`. Open `/?role=umpire` in another tab, choose **More → Exit match** if the sample scorecard is open, then enter the assigned game's displayed PIN. The organizer desk shows the reserved court as in play after the umpire opens the scorecard.

Preview-only viewport checks: append `?viewport=390`, `?viewport=834`, or `?viewport=1440` to the preview address. The desktop fixture scales a 1440 × 1024 frame uniformly for visual comparison. These fixtures are not production routes.

### Clubhouse theme and venue

The color-mode control cycles Light, Dark and Pure black (OLED/AMOLED). Pure black uses #000 for the page, panels, navigation and projector surfaces while retaining high-contrast text and lime accents. The shared navy/lime theme covers Registration, Organizer, Umpire, Spectator and Projector views. Setup includes an optional Location / venue field (200 characters), which is shown on registration and spectator pages when populated. Venue edits follow the existing setup phase lock. The isolated preview supports `?role=organizer`, `?role=umpire`, and `?role=projector` with demo-only data; these query parameters have no effect on the production Worker.

### Game Day queue recommendations, holds and no-shows

In **Game Day Desk → Championship matchups**, choose any division and select entries for its existing opening championship games. Options show group and place from validated standings. After the division’s group stage is settled, save the edited matchups together. A qualifier can appear in one opening game. Assigned and started games are locked, and later rounds advance from their results as usual.

Use **Manual progression game** in the same panel to choose a championship stage and create a game or update an unassigned game slot. Select qualified entries or verified earlier-stage winners. The Bronze Match also offers validated semifinal losers. Existing gold and bronze games are reused. Select **Choose court** after saving and use the normal assignment controls. A manual game's result can be selected for a later game once validated.

Organizer → Run tournament → Game day desk recommends ready games for each free court. Recommendations follow bracket rotation, player overlap, rest and earlier-result validation; they refresh with shared state and are checked again on assignment. Selecting an assignment reserves the court and advances rotation. Recommendations alone make no changes.

Open **Queue selection** to choose the divisions that can be queued and assigned. Choose all schedule dates, a specific Philippine date, or unscheduled games, then select **Apply queue selection**. The choice is shared across organizer devices. Clear the division checkboxes to pause new assignments. Current court assignments and holds are still available in the desk, and **View division** narrows the displayed list.

Game Day Desk prefers the first court used by each pool or championship bracket. It can use a scheduled court for the first game, then use another available court whenever the preferred one is busy or unstaffed. Organizers can choose a different court for any eligible game.

Hold game removes an unstarted game from the ready queue and releases its reservation. An optional organizer-only note explains the delay. Return to queue checks eligibility again and requires a new court assignment. Games already opened for play or scored cannot be held through this queue control.

No-show / forfeit asks which entry is absent and awards the opponent the match. In doubles, this applies to the pair. The absent entry receives 0 and the opponent receives the configured winning score (31–0 by default, or the stage override). Best-of-three awards two winning sets, such as 21–0 and 21–0. The winning points are captured when the forfeiture is recorded. Played scores remain separately available for correction; clearing the forfeiture restores them. Older forfeitures without a captured award derive it from their match rule. Validate the result before its win/loss and awarded points count in standings or advance players. An unplayed no-show adds no rest delay. Use **Clear forfeiture** before validation. For a validated default or no-show, go to **Game Day Desk → validated results**, select **Reopen game**, and enter a reason. The result comes out of the standings and an unplayed game returns to the queue for a new court assignment. Reopening is blocked if a dependent championship game is already assigned or started. These actions use organizer authorization and revision checks. Held and forfeited games reject umpire scoring.

### Projector court overview and slideshow settings

Organizer → Run tournament → Projector settings controls which slides appear, their order, and 5–300 seconds per page. Save explicitly to update the shared display preferences, or preview unsaved settings first. Court details can show player names, live scores, division/game numbers and available courts. Auto-advance can be paused. Timing applies to every page of a slide, including each division/pool standings page.

The court overview uses the configured number of courts; 12 courts fit in two rows of six on a large fullscreen display. Smaller displays paginate whole court rows. Fullscreen hides projector controls and site navigation; press Escape to exit. The same clean projection layout is retained when native fullscreen is unavailable. In play means physical occupancy, Reserved means a dispatched game awaiting players, and Available means neither; a planned schedule assignment alone does not occupy a court. After the deciding set saves, the umpire selects **Complete game** to release the court and send the result to the organizer. Game Day Desk recommends an eligible next match for an available court; an organizer confirms the assignment. Result validation remains separate. The slide follows the shared Light, Dark or Pure black mode and never displays PINs, contacts, receipts or staff alerts.

Projector-sized displays scale the complete presentation proportionally from a 1920 × 1080 reference using both available dimensions. This supports 720p, HD/1080p, 2K, 3K and 4K without capping text or score size. Other aspect ratios use their available logical space; narrow organizer previews keep their responsive layout and pagination.

Existing v5 tournament data receives default display preferences during hydration without a schema migration. Preference saves require organizer access and the current revision, and update only preferences. A conflict retains the draft for review and retry. The optional `RACKETEERS_PREVIEW_COURTS=1` environment flag selects a fictional 12-court fixture for `npm run dev` only.

Feature branches and pull requests run the Linux verification workflow (tests, lint, build and built-Worker rendering) before release. Production still deploys through the existing main-branch Cloudflare workflow and its existing Worker, D1 and R2 bindings. This display change requires no data migration; recovery is a source revert/redeployment or rollback to the previous Worker version with the same storage bindings.

### Projector sponsors

Organizer → Run tournament → Projector settings includes a Sponsors slide and a Sponsor images library. Select multiple PNG/JPG/WebP files, edit their public names, then upload. Add more at any time or remove an image from the display. All images share one slide, using the Sponsors timing (15 seconds by default), visibility and order controls. The green Fruitas wordmark leads above the centered grid; without that logo, all sponsors share the grid. The slide uses a white background in Light mode, navy in Dark mode, and black in Pure black mode. Empty libraries are skipped. Open projector screens refresh the library every 15 seconds. Images preserve their artwork and keep transparency during browser conversion to PNG, up to 2000 pixels on the longest side. Sponsor uploads have no app-level byte limit. Browser decoding and Cloudflare request limits still apply.

`/api/sponsors` permits public reads of listed sponsor images. Upload and removal require organizer write access and pass the shared same-origin and rate checks. PNG uploads are validated as they stream into R2 and require a declared byte length. The separate D1 `sponsor_images` table is created lazily, with immutable images at `sponsors/<UUID>.png` in the existing private `PAYMENT_PROOFS` bucket. Concurrent additions do not overwrite each other or tournament saves. Removal hides the database listing and public endpoint access but retains the object for recovery. Failed database inserts may leave an unlisted object; the public endpoint cannot read it. Receipt and payment QR uploads still have a 2 MiB byte limit. Sponsor metadata and objects need separate backup from tournament JSON; source rollback leaves them intact. The isolated design preview also supports in-memory sponsor uploads, which disappear when the preview server restarts.
