# Manual end-to-end test flow (local)

Run this on your Mac **before** touching staging or production. Every step has an expected result. If one
fails, write down the step number and what you saw, and fix it locally first.

Tick the boxes as you go. Use a **private/incognito window** so no old cookies get in the way.

## 0. Prepare

```bash
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
npm install
npm run services:up          # Postgres + Mailpit
npm run db:migrate -w @narua/api
npm run dev                  # web http://localhost:5173, api http://localhost:4000
```

- Mail inbox (every email the app sends): http://localhost:8025
- [ ] `npm run check` passes (lint, types, unit tests, build)
- [ ] `npm run test:db -w @narua/api` passes
- [ ] `npm run test:e2e` passes (if it fails once on a fresh start, run it again: known Vite first-run reload)

## 1. Public pages (signed out)

- [ ] http://localhost:5173/ shows hero, features, how-it-works, pricing, contact. No console errors (F12).
- [ ] Header links and footer links all open the right page. About, Pricing, Contact, Terms, Privacy load.
- [ ] Light theme by default; the header toggle switches to dark and back, and the choice survives reload.
- [ ] Mobile width (browser dev tools, 390 px): menu works, nothing overflows sideways.
- [ ] Pricing: Monthly/Yearly toggle changes prices; Pro shows "Start free trial".
- [ ] Unknown URL (`/nope`) shows the 404 page.

## 2. Contact form

- [ ] The form has **no Subject** field. It has Name, Email, Phone, **Preferred date and time** (a date-time picker), **Country** (a drop-down of country names, pre-filled from your browser language), Message. Under the picker it says "Your time zone: <your zone>".
- [ ] Submit an empty form: field errors appear, including "Please choose a date and time". A past time shows "Please choose a time in the future"; more than a year ahead shows "within the next year".
- [ ] After a successful send, Mailpit shows "New call request from <name>" with Country (by name), Preferred time (in your zone) and the same time in UTC. In the admin panel → Messages the card is titled "Call request: <date and time>" and shows the country, phone and preferred time (old messages keep their old subject).
- [ ] Fill it in and send (local Turnstile test keys always pass). Success message appears.
- [ ] Mailpit shows the message sent to `CONTACT_INBOX`.
- [ ] Send 6+ times quickly: the rate limit message appears.

## 3. Register and activate

- [ ] `/register`: short password (<8 chars) is rejected; mismatch/missing terms rejected.
- [ ] Register with a new email, country code and phone. The page says to check your email.
- [ ] Mailpit has an activation email. Click the link: account activated, `?token=` disappears from the URL.
- [ ] Clicking the same link again says it is invalid/used.
- [ ] Register the same email again: the response looks identical (no "already exists").
- [ ] Register another email with the **same phone**: rejected (phone is unique).
- [ ] Try to sign in **before** activating (with a second new account): refused with a clear message; "resend activation" sends a new email.

## 4. Sign in, sign out, remember me

- [ ] Wrong password and unknown email give the **same** message.
- [ ] 5 wrong passwords: temporary lock message.
- [ ] Correct login without "Remember me": dashboard opens. Close the browser completely, reopen: signed out.
- [ ] Correct login **with** "Remember me": close and reopen the browser: still signed in.
- [ ] `/login` and `/register` while signed in redirect to the dashboard.
- [ ] Visiting `/dashboard` signed out redirects to `/login?next=...` and returns after login.
- [ ] Sign out works; Back button does not show private pages.

## 4b. Header user menu

- [ ] Signed in, the header shows the Dashboard (Admin) button and, right after it, a round avatar with the first letter of your email.
- [ ] Click it: a dropdown shows "Signed in as <email>", **Account settings**, **Subscription** (clients) or **Admin panel** (admins), and **Log out**. Escape, a click elsewhere, or going to another page closes it.
- [ ] **Subscription** opens Account settings scrolled to the Subscription card. **Log out** signs you out.
- [ ] The dashboard and the admin sidebar no longer have email / Account settings / Log out; on a phone-width window the same items are in the hamburger menu.
- [ ] Signed out, no avatar is shown.

## 5. Forgot / reset password

- [ ] `/forgot-password` with a real and a fake email: identical response.
- [ ] Mailpit has a reset email only for the real one. The link opens the reset form.
- [ ] Set a new password (8+ chars). Old password no longer works; new one does.
- [ ] The link cannot be used a second time.
- [ ] Existing sessions on other browsers were signed out after the reset.

## 6. Account settings (`/account`)

- [ ] Change password (needs current password).
- [ ] Change phone number.
- [ ] Change email: confirmation goes to the **new** address; after confirming, login uses the new email.
- [ ] Devices list shows this session; "sign out other devices" works.
- [ ] Data export downloads a JSON file with your data.
- [ ] Delete account (needs password): you are signed out, the same email can register again.

## 7. Dashboard without a plan

- [ ] A new, activated user sees **only the plans** (no projects, no files).
- [ ] In the browser console, `fetch('/api/projects')` returns 403 `SUBSCRIPTION_REQUIRED`.

## 7b. Free trial (in-app, no Stripe)

> The dashboard's **Subscription** panel (plan details or the trial question) is the first thing on the page, above the "Dashboard" title.

- [ ] A new activated user sees plan cards including **Free**. Click its button: a dialog shows **From** (now) and **To** (7 days later), the expiry sentence, **Confirm** and **Cancel**. Cancel closes it with nothing started.
- [ ] Confirm: the dashboard now shows **no plan cards**, the task list with **Add Task**, and under "Signed in as": "Free trial · Pro access · expires <date time>" with **Continue subscription? Yes / No**. A "trial started" email is in Mailpit.
- [ ] The Subscription panel starts **collapsed** for a paying user (one small line, e.g. "Pro · Monthly · $… · renews …") and **expanded** for a free-trial user (it asks "Continue subscription?"). Click the header to toggle it: a paid plan expands to show **Manage billing**; a free trial collapses to "Free trial · Pro access · expires …".
- [ ] **Add Task** works during the trial (create a task, upload an image).
- [ ] **Yes** opens `/plans`: paid plans only, **no Free card**.
- [ ] **No** asks to confirm, then ends the trial at once: the dashboard shows the red alert "already used your free trial… deactivated before <date time>" (about 3 months ahead) and the plan cards without Free. A "trial ended" email arrives.
- [ ] The trial cannot be started again (API returns 409); the Free card is gone.
- [ ] Account settings → Subscription shows "Free trial" with **End free trial** while it runs.
- [ ] Deactivation (simulate): in psql run `update free_trials set deactivate_at = now() - interval '1 day' where user_id = (select id from users where email='<email>');` then wait for the hourly job or restart `npm run dev` (it runs at start). The user is signed out and cannot sign in ("account has been disabled"); a "deactivated" email arrives; nothing is deleted.
- [ ] Admin → Users → filter **disabled**: the user shows "Deactivated (trial)". Open them → **Activate account**: they can sign in again and the alert shows a fresh ~3 months.
- [ ] A user who subscribed to a paid plan is never deactivated by this.

## 8. Subscribe, trial and billing

> Needs Stripe **test mode** set up (see PROJECT_STATUS.md "Owner" steps) with `STRIPE_SECRET_KEY` and the six Payment Links (after-payment redirect `http://localhost:5173/billing/success`) in
> `.env`, and `stripe listen --forward-to localhost:4000/api/billing/webhook` running. Skip to section 9 if
> Stripe is not configured yet and mark this section "blocked: Stripe".

- [ ] Pricing → "Start free trial" (signed out) goes to login, then lands on the dashboard; clicking a plan card opens Stripe.
- [ ] The Stripe page shows your email prefilled and, for Pro, a 7-day trial.
- [ ] Pay with test card `4242 4242 4242 4242`, any future date, any CVC.
- [ ] You land on `/billing/success`, which waits briefly and then sends you to the dashboard with the plan active/trialing.
- [ ] Dashboard now shows projects. An activation email is in Mailpit.
- [ ] A second trial is **not** offered to the same account after it has subscribed once.
- [ ] Account settings → Subscription shows the plan, status, amount paid and the end date. "Cancel subscription" asks to confirm, then shows "Cancelled… access until <date>"; a "cancellation scheduled" email arrives (once); the dashboard still shows projects.
- [ ] Account settings → **Subscription** shows the plan, status, amount paid and the end date. During a trial it says "$0.00 so far" and what is charged afterwards.
- [ ] "Cancel subscription" asks you to confirm, then shows "Cancelled… access until <date>" and the button is gone. One "cancellation scheduled" email arrives, and the dashboard still shows projects.
- [ ] Subscribing a second time (e.g. a leftover trial in Stripe for the same email) cancels the older subscription: only one stays active in Stripe.
- [ ] Customer Portal opens from the account/billing page. Cancel there: "cancellation scheduled" email, access stays until period end.
- [ ] Failed payment (test card `4000 0000 0000 0341` as the renewal card): email goes to the user and owner; SMS is only logged in the API console (no Twilio keys).

## 9. Admin panel

1. [ ] Make yourself owner: `npm run admin:promote -w @narua/api -- you@example.com owner` (account must be activated).
2. [ ] Sign in: you are sent to `/admin/setup-2fa`. Scan the QR code with an authenticator app, enter the code, **save the 10 recovery codes**.
3. [ ] Sign out, sign in again: the password alone does not open `/admin`; the 6-digit code is required.
4. [ ] Reusing the same code twice is rejected. A recovery code works once.
5. [ ] Overview, Users, Tasks, Messages, Audit log, Team pages all open.
6. [ ] Users: open a client; their subscription status is visible.
7. [ ] Messages: the contact form message from section 2 is there.
8. [ ] Team: invite/promote an admin (second account). It must set up 2FA on first login. The owner can reset that admin's 2FA.
9. [ ] A normal client visiting `/admin` is refused; `fetch('/api/admin/users')` returns 403.

## 10. Admin works on a client's task

(First let a client with a plan create a task: section 10b.)

- [ ] Admin → Users → a client: there is **no "New task"** button; Admin → Tasks: no way to create a task either.
- [ ] Open the client's task: four tabs **Client Task**, **Provide Update**, **History**, **Chat with the client**, opening on **Client Task**.
- [ ] **Client Task** is read-only: Project Name, Task Type, Priority, Summary are boxes you cannot type in; Details, the client's attachments (download links) and images (click to open full size, **Download** link) are shown. There is no "Save changes" button and no upload box.
- [ ] **Provide Update**: write an update, add a link, drop an image and a PDF on the attachments box, untick **Internal note** (it is ticked by default and the button says **Save draft**), click **Post update**: the client gets an email (mentioning the files); the update appears in the **History** tab with the picture and the file link. Post an **internal note** with a picture: no email; the client cannot see the note or open its picture (404).
- [ ] A fake file (renamed `.pdf`), a virus test file, a password-protected ZIP, a file over 2 MB or more than 10 files: the whole update is **refused with a clear message and nothing is posted**.
- [ ] At the **top** of the same form: **Status, progress and due date** (no Save status button; saved when you Save draft or Post update). Set Done: the client gets a "done" email, the chat becomes read-only.
- [ ] **Chat with the client**: while you are on another tab and the client sends a message, a red **count badge** appears on the tab within about 5 seconds; opening the tab shows the message and clears the badge. Your reply reaches the client's chat.
- [ ] As the client: Details shows only their own attachments; **Narua Response** shows the status, the update, its link and its attachments (image visible, files downloadable), never internal notes.
- [ ] Open an image/file URL as another client or signed out: refused. Audit log lists these admin actions.

## 10b. Clients create their own tasks

- [ ] A client with a plan or trial sees **Add Task** on the dashboard; a client without one sees only the plans.
- [ ] The form has, in order: **Project Name**, **Task Type**, **Priority**, **Summary**, **Details**, **Attachments (optional)**. Submitting it empty shows an error under Project Name, Task Type, Priority and Summary.
- [ ] Task Type lists Digital Design, Experience Design, Component Development, Web Development, Others. Priority lists Blocker, Critical, High, Medium, Low.
- [ ] **Details** starts with the headings "Provide detailed description", "Any useful links I can refer" and "Key Notes"; you can type under them, edit or delete them.
- [ ] The Attachments box is a dashed drop zone: **click anywhere on it** (not just a button) to open the file chooser, or **drag files onto it** (the box highlights and says "Drop to add the files"). Both add the files to the list.
- [ ] Virus scan (needs ClamAV: `npm run services:scan`, wait until `docker ps` shows it healthy, set `CLAMAV_HOST=127.0.0.1` in `.env`, restart `npm run dev`): a file containing the harmless EICAR test text is refused with "a virus was detected" (also inside a ZIP); a password-protected ZIP is refused ("password-protected files cannot be accepted"); with ClamAV stopped, uploading a PDF shows "File scanning is temporarily unavailable" and nothing is stored.
- [ ] A file over **2 MB** is refused in the form ("larger than 2 MB"); if one slips through, the server answers "Each file must be under 2 MB." and stores nothing. Admin image uploads have the same 2 MB limit.
- [ ] Attach a PDF, an image, a ZIP and a .csv: all listed with a Remove button. A `.exe` or `.js` file is refused in the form. A file renamed to `.pdf` that is not a PDF is refused by the server (the task is still created and you are told).
- [ ] Create task: you land on the task page showing Task type, Priority, status **Requested**, Details, an **Attachments** card with working download links (PDF/ZIP/CSV download, not open in the page) and the image gallery.
- [ ] Another client cannot open the download link (404); signed out it is refused (401); an admin can download it.
- [ ] The owner gets an email "New task from …" that includes the task type and priority. The task is in the admin list and in the audit log.
- [ ] Admin → Tasks: Priority and Type columns, filters "All priorities" / "All task types", Blocker tasks listed first. The admin task page shows the Attachments card.
- [ ] The client cannot choose status or progress. `<script>` in the rich text never runs.

## 10c. Client workspace and task chat

- [ ] **Live chat (WebSocket):** with the client's Chat tab open in one browser and the admin's Chat tab in another, type in one: the other shows "… is typing" within a second or two; send: the message appears on the other side immediately (not after 5 s). With the admin on another tab, the red count badge appears at once when the client sends. Stop the API for a minute and restart it: the chat keeps working (polling) and reconnects by itself.

- [ ] The dashboard (client with a plan or trial) has two columns: **Your tasks** on the left (Add Task, search, sort, the list) and the selected task on the right. On a phone the list is above the task.
- [ ] Each row in the list shows the task's **Summary on a single line** ending in … when it is too long (not the project name; hover shows the project name), with the priority and status badges below.
- [ ] Click a task in the list: the right side switches to it. The three tabs are **Details**, **Narua Response**, **Chat**; the panel **opens on Narua Response** for every task you select (arrow keys move between tabs).
- [ ] **Details**: Project Name, Task Type, Priority and Summary are read-only boxes (you cannot type in them); the Details text, attachments and images are shown.
- [ ] **Narua Response**: status, progress, due date and the updates the admin posted (with links); internal notes never appear. Post an update in the admin panel and check it shows here.
- [ ] **Chat**: write a message and press Enter (Shift+Enter makes a new line): it appears on the right side as "You". In the admin panel (task page → "Chat with the client") the message is there, and an admin reply appears in the client's chat within about 5 seconds without reloading.
- [ ] Emails: the first client message emails the owner/admins; the first admin reply emails the client; further messages within 15 minutes send no more emails.
- [ ] **One task at a time**: while the task is Requested / In progress / In review / On hold, **Add Task is greyed out** with the hint; typing /projects/new by hand and submitting is refused ("You already have an open task…"). Mark the task Done in the admin panel: Add Task is enabled again and the chat shows "This task is done, so the chat is read-only" (admin side too).
- [ ] **Close task** is a glossy green button (Apple-Card style) at the top right of the task panel, next to the title. Click it: a confirmation appears ("…This cannot be undone"); **Keep it open** leaves everything as it was; **Yes, close task** marks the task Done (button disappears, status Done in the list, progress 100%), the chat becomes read-only, **Add Task** is enabled, and the owner/admins get an email "<client> closed …". In the admin panel the task shows Done.
- [ ] The sort control is a small icon button next to the search box; clicking it opens the five sort choices (it is a real drop-down, also usable with the keyboard).
- [ ] Search finds tasks by project name or summary; "No tasks match your search." when nothing does. Sort: Newest, Oldest, Priority, Status, Name.
- [ ] An old link `/projects/<id>` opens the dashboard on that task.

## 10d. Activity log

- [ ] With `npm run dev` running, `logs/` (project root) contains `narua-<today UTC>.log` (permissions `-rw-------`). `npm run logs` follows it live.
- [ ] Backend activity beyond requests: after registering you see `[mailer] email sent to=… subject="Activate your Narua account"`; uploading a file shows `[virusScan] scan clean|infected`; a Stripe test event shows `[stripe] webhook handled type=…`; every hour `[cleanup.ts] finished` and `[trial.service.ts] maintenance: …` lines appear when something happened.
- [ ] Click around the app (sign in, dashboard, open a task, send a chat message, close a task). Every step appears: `[http]` lines for requests, `[tasks.service.ts]` / `[auth.service.ts]` … lines for actions, and `[browser]` lines for page changes, clicks (button names), form submits and API calls with `src=` and `page=`.
- [ ] Search the file for your password and for a chat message text: neither appears (a failed or successful login shows `args={email,password,remember}`, keys only; chat shows lengths only). Emails and IP addresses do appear.
- [ ] Set `ACTION_LOG=debug` in `.env` and restart: health/polling lines, argument details and `render #n` lines (with changed props) appear. `ACTION_LOG=off`: no file lines are written.
- [ ] Rotation: stop the server, rename the file to yesterday's date and create an old one (`touch logs/narua-2026-01-01.log`), start the server: the old file is deleted, yesterday's stays, a new file for today starts. (At UTC midnight the same happens automatically.)
- [ ] On the production build (`CLIENT_LOG` unset) no `[browser]` lines are written; on staging (`CLIENT_LOG=on`) they are.

## 10e. Site analytics (admin → Analytics)

- [ ] Sign in as the owner and open **Analytics** in the admin sidebar. Run `npm run analytics:seed -w @narua/api -- --clear 60` first for sample data: the six tiles, the chart, top pages, sources, countries, states, cities, campaigns, devices, busiest hours and Conversions all fill in. Pick **Today / Last 7 days / 30 / 90 / 12 months**: the old numbers stay (dimmed) while the new ones load. Every number is compared with the period before (green = better, red = worse).
- [ ] Hover the chart: a line and a readout (day, page views, visitors). Click it and use the left/right arrow keys; **Show table** lists the same numbers. Toggle the dark theme: everything stays readable. Narrow the window to phone width: no sideways scrolling.
- [ ] Real visits: clear the sample data (`-- --clear` with `0` is fine, or just look at "Today"), open a **private window**, visit `/`, `/pricing`, `/about`, click **Book a call**. Within a minute they appear (Top pages, "Button clicks" under Conversions). On your own computer the country shows as **Unknown** (127.0.0.1); the page says the location database is not installed. After `npm run geoip:update -w @narua/api` (about 100 MB) a real visitor from the internet would show a country.
- [ ] Your own visits as owner/admin are **not** counted (browse the public pages while signed in as the owner: the numbers do not move). Visiting `/dashboard` or `/login` is never counted.
- [ ] Privacy: on **/privacy** tick "Do not count my visits": visit other pages, nothing is sent (browser dev tools → Network shows no `/api/analytics/` calls) and the box stays ticked after a reload. Browsers with "Do Not Track" or Global Privacy Control are not counted either.
- [ ] Sending the contact form, creating an account and starting the free trial each add one to Conversions, credited to the source of the visitor's first visit that day (use a private window that first opened a public page).
- [ ] The database holds no IP address: `select * from page_views limit 3;` shows a 32-character `visitor_hash`, country/region/city, device, browser, source, but no IP and no user-agent text.

## 11. Security spot checks

- [ ] Cookie `narua_session` is `HttpOnly` (DevTools → Application → Cookies). Nothing sensitive in localStorage.
- [ ] `curl -X POST localhost:4000/api/auth/login -H 'Origin: https://evil.com' -H 'Content-Type: application/json' -d '{}'` is rejected.

## 12. Production build on your Mac

> This is the owner's **staging**: see [`LOCAL_STAGING.md`](LOCAL_STAGING.md) for the settings (Turnstile, Stripe CLI, local-only Payment Links) and the commands.

```bash
cp deploy/local.env.example deploy/local.env   # first time only
npm run prod:local                              # http://localhost:8080
```

- [ ] Home, About, Pricing load; `/dashboard` signed out goes to login (SPA fallback works); refresh on a deep link works.
- [ ] Register works (mail goes to Mailpit via `host.docker.internal`).
- [ ] No red errors in the console, especially no "Content Security Policy" messages.
- [ ] `npm run prod:local:down` stops it.

## When everything is ticked

Staging and production setup can begin (see `PROJECT_STATUS.md`, Phase 7). Record the date and any known
issue below.

| Date | Tester | Result / issues |
| ---- | ------ | --------------- |
|      |        |                 |
