# Interview guide: AI product features and non-deterministic model behavior

> Written for: the owner, preparing for interview questions such as "describe an end-to-end AI feature you shipped: backend orchestration, frontend experience, and how you handled non-deterministic model behavior in the UI".
>
> **Read this first.** The Narua Design repository has **no AI feature**: no model call, no LLM dependency. The only AI item is roadmap Phase 8 ("AI summary of task progress"), which is deferred and not built. This guide therefore does **not** describe an AI feature this project shipped. It gives you (1) an honest way to answer, (2) the engineering principles that make the answer strong, and (3) the places in this repo where the _same engineering problems_ were solved for non-AI services, labelled "not AI" every time so nobody can mistake them for AI work.

---

## 1. How to answer honestly (three versions, pick the one that is true for you)

**If you have shipped an AI feature somewhere else:** use the structure in sections 2 to 5 with _that_ feature's facts. Do not borrow details from this project.

**If you have not shipped one:** say so in one sentence, then show you understand how it must be built:

> "I have not shipped a production LLM feature yet. The closest thing in my own project is a deferred roadmap item, an AI progress summary for client tasks, and I designed the architecture so it would drop in. Let me walk you through how I would build it, and show you the production patterns I already use for unreliable, slow, expensive, or untrusted dependencies, because those are exactly the problems a model call introduces."

**If you built a prototype:** be precise about the boundary: "I built it as a prototype with a fake model behind an interface and tests; it was never used by customers."

**Never say:** "we shipped an AI summary", "our model", or give accuracy numbers you do not have. A single probing question ("how did you evaluate it?") ends that answer.

---

## 2. The shape of an end-to-end AI feature

```
 BROWSER                         API (orchestration)                          MODEL PROVIDER
 ───────                         ───────────────────                          ──────────────
 button "Draft summary" ───►  1. authenticate, authorize, rate limit
                              2. check budget + feature flag (kill switch)
                              3. build context  (only what is needed, minimised,
                                                 untrusted text clearly delimited)
                              4. render versioned prompt (prompt v7)
                              5. call model ─────────────────────────────────►  generate
                                     │  timeout, one retry, cancel                │
                              6. ◄────────────────────────────────────────────  text / JSON
                              7. validate against a schema (zod), repair or reject
                              8. safety checks (length, forbidden content, PII)
                              9. store DRAFT with provenance
                                 (model, prompt version, input hash, tokens, time)
 draft shown, labelled  ◄───  10. return {status, draft, id}
 "AI-generated, review"
 human edits / regenerates / approves
 approve ───────────────────►  11. publish (only now visible to the customer)
                              12. log + metrics (acceptance, edit distance, cost, latency)
```

```mermaid
sequenceDiagram
    autonumber
    participant U as Admin (browser)
    participant A as API
    participant M as Model provider
    participant D as Database
    U->>A: POST /tasks/:id/summary/draft
    A->>A: auth, rate limit, budget, flag
    A->>D: load task, updates, chat (minimised)
    A->>M: prompt v7 + delimited context (timeout, 1 retry)
    M-->>A: JSON or text
    A->>A: validate schema, safety checks
    A->>D: save draft + provenance (prompt version, tokens, input hash)
    A-->>U: 200 {draft, id, status: "needs_review"}
    U->>U: edit, regenerate, or approve
    U->>A: POST /summary/:id/approve
    A->>D: publish and write an audit log entry
```

**The sentence to remember:** _the model is an unreliable, slow, expensive, untrusted-input component. Everything around it is ordinary, careful backend engineering._

---

## 3. Non-deterministic behavior: what it means and the design rules

Non-determinism means the **same input can produce different outputs**, outputs can be wrong in a confident tone, and latency and cost vary per call. Lowering the sampling temperature reduces variation but does not remove it, and a provider can change a model behind the same name. So you design for variation instead of hoping it away.

### 3.1 The UI rules

| Principle                                          | What it looks like                                                                                                                               | Why                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| **Output is a draft, never a fact**                | Label "AI-generated draft. Check before sending." Nothing reaches a customer without a human action                                              | The model can be fluent and wrong                                                                     |
| **Human in the loop by default**                   | The safe action is the default; sending needs an explicit approve                                                                                | Same reasoning as a confirmation before a destructive action                                          |
| **Editable, regenerable, undoable**                | Edit in place; "Regenerate" keeps the previous version; version history and diff                                                                 | Users must be able to steer and recover; regeneration gives a _different_ answer, so keep the old one |
| **Design every state**                             | idle, generating (with cancel), partial/streaming, success, empty, invalid output, refusal, timeout, rate limited, budget reached, provider down | The failure states are most of the product                                                            |
| **Never block the core task on the model**         | If generation fails, the page still works (for example the plain timeline of updates)                                                            | Fail soft for convenience features                                                                    |
| **Stable layout while streaming**                  | Reserve space, append text without shifting buttons, `aria-live="polite"` for screen readers, a stop button                                      | Streaming text moves things under the cursor                                                          |
| **Show provenance**                                | "Based on 6 updates and 14 messages", links back to the sources                                                                                  | Lets the user verify and builds appropriate trust                                                     |
| **Do not regenerate on every render or page load** | Generate on an explicit click, cache by input hash, store the result                                                                             | Otherwise the same page shows a different answer each visit and costs money each time                 |
| **Set expectations**                               | Progress text, typical wait, "this can take up to 20 s"                                                                                          | Latency is variable                                                                                   |
| **Collect cheap feedback**                         | Thumbs up/down and "edited before approving"                                                                                                     | Your best quality signal is what users change                                                         |
| **Honest uncertainty**                             | "I could not find enough information" is a valid output; the prompt must allow it                                                                | Forcing an answer causes invented content                                                             |

### 3.2 The backend rules

| Principle                             | Practice                                                                                                                                                                                                                               |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Structured output**                 | Ask for JSON that matches a schema (use the provider's structured-output or tool-calling feature where available); parse and validate with the same zod schema you use elsewhere; on failure retry once with the error, then fall back |
| **Treat all input text as untrusted** | A client's task text or chat message is **prompt injection** surface: delimit it, tell the model it is data not instructions, never give the model tools that act on its own, validate output                                          |
| **Minimise and protect data**         | Send only the fields needed; strip secrets and personal data you do not need; decide retention and provider terms before shipping; never log full prompts that contain customer data                                                   |
| **Timeouts, one retry, cancellation** | A model call is a slow network call: hard timeout, a single retry on transient errors, abort when the user leaves                                                                                                                      |
| **Budgets and rate limits**           | Per-user and global limits plus a monthly cost cap with an alert and a kill switch (feature flag)                                                                                                                                      |
| **Idempotency**                       | A repeated click or retry must not create duplicates or double charges: idempotency key per draft request                                                                                                                              |
| **Sync or async**                     | Short calls: request/response. Long or heavy: create a job, return an id, the UI polls or subscribes (or stream with server-sent events)                                                                                               |
| **Versioned prompts**                 | Prompt text lives in code with a version; every stored result records `prompt_version`, `model`, `input_hash`, token counts, latency                                                                                                   |
| **Fallbacks**                         | Provider down or output invalid: show the non-AI version of the page, queue a retry, tell the user                                                                                                                                     |
| **Testability**                       | The model sits behind an interface and is injected, so unit tests use a fake that returns fixed, bad, slow, and malformed outputs                                                                                                      |

### 3.3 Evaluation (the part interviewers value most)

You cannot test a non-deterministic feature with "expect equals". You build a **measurement loop**:

1. **Golden set:** 50 to 200 real, anonymised cases with what a good answer must contain (facts, tone, length), plus tricky cases (empty input, hostile input, very long input, another language).
2. **Automatic checks:** schema valid, length within limits, contains required facts, contains no forbidden content, no unsupported claims (check numbers and names against the source).
3. **Model or human grading** for the fuzzy qualities: use a grader with a rubric, and **sample human review** to keep the grader honest.
4. **Regression gate in CI:** a prompt or model change must not lower the score; keep the previous version to compare.
5. **Production metrics:** approval rate, edit distance between draft and approved text, regeneration rate, thumbs, latency p50/p95, cost per feature use, error and fallback rate. A rising edit distance means quality drift.
6. **Rollout:** feature flag, internal users first, small percentage, watch the metrics, instant kill switch.

---

## 4. Your project's real patterns that solve the same problems (all **not AI**)

Use these as "related experience", with the label. They are true and checkable in the code.

| Engineering problem an AI feature has                                 | The same problem, solved in this repo (not AI)                                                                                                                               | Where                                       |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| **Never trust a slow, flaky external service; keep the core working** | Email send failure never loses data: "save first, notify second", the message is flagged `email_sent = false`                                                                | `modules/contact/contact.service.ts`        |
| **Fail soft or fail closed, on purpose**                              | Bot check and analytics fail **open**; the virus scanner fails **closed** (unavailable means upload refused with 503)                                                        | `lib/virusScan.ts`, `modules/analytics`     |
| **Eventual consistency in the UI**                                    | After paying, the page polls until the webhook has landed, with a 30 s timeout and an honest "still confirming" state                                                        | `routes/billing-success.tsx`                |
| **Idempotency and retries**                                           | Stripe may deliver a webhook twice; processed event ids are stored                                                                                                           | `stripe_events` table, `billing.service.ts` |
| **Do not trust the event, re-read the truth**                         | Webhook handlers re-read the subscription from Stripe so out-of-order events are harmless                                                                                    | `billing.service.ts`                        |
| **Cost cap**                                                          | A monthly SMS budget enforced from the database                                                                                                                              | `modules/sms`                               |
| **Rate limiting and abuse control**                                   | Per-IP and per-email limits on public and sensitive routes                                                                                                                   | `middleware/rateLimit.ts`                   |
| **Everything behind an interface, injected, with fakes**              | `BillingGateway`, `Mailer`, `CaptchaVerifier`, `VirusScanner`; the real ones are passed in `server.ts`, fakes in tests                                                       | `app.ts` (`AppDeps`), `test/fakes.ts`       |
| **Observability without leaking data**                                | Every request, action, email, scan and webhook is logged with secrets redacted by key name and free text reduced to its length                                               | `lib/actionLog.ts`                          |
| **Untrusted input handling**                                          | Rich text is sanitised server-side, uploaded files are checked by content, images re-encoded                                                                                 | `lib/sanitize.ts`, `lib/attachments.ts`     |
| **Human in the loop to prevent accidents**                            | The admin "Provide Update" form defaults to **Internal note** (a draft only admins see); posting to the client needs an explicit untick. This is a UX safety default, not AI | `components/admin/UpdatesPanel.tsx`         |
| **Versioning and rollback**                                           | Immutable images tagged by commit, rollback by redeploying the previous tag                                                                                                  | `.github/workflows/deploy*.yml`             |
| **Feature switches**                                                  | Repository variables switch deploys and the production gate                                                                                                                  | `deploy.yml`, `PRODUCTION.md`               |
| **Privacy by design**                                                 | Analytics without cookies or stored IPs; documented in the privacy policy                                                                                                    | `modules/analytics`                         |

---

## 5. Worked example: how I would build Phase 8 (clearly a **design**, not shipped)

**Feature:** on the admin task page, "Draft progress summary" writes a short, client-friendly summary from the task request, the team updates and the chat. The admin edits and publishes it; the client then sees it under "Narua Response".

**Backend (follows the repo's conventions):**

- Module `modules/summaries`: `summaries.routes.ts` → `summaries.service.ts` → `summaries.repository.ts`.
- `ModelGateway` interface (`generate(prompt, options) → {text, usage}`) injected through `AppDeps`; a fake gateway for tests; the real one calls the provider with a timeout.
- Table `task_summaries (id, task_id, body, status [draft|published|rejected], prompt_version, model, input_hash, tokens_in, tokens_out, created_by, created_at, published_at)`.
- Budget: a monthly cap enforced from this table, like `sms_messages`; kill switch via an environment variable; per-admin rate limit.
- Context builder: last N updates and messages, plain text only, each wrapped in delimiters, secrets and emails stripped.
- Output contract (zod): `{ summary: string (≤ 600 chars), nextSteps: string[] (≤ 3), openQuestions: string[] }`; invalid JSON gets one repair retry, then a "could not generate" state.
- Idempotency key per click; an identical `input_hash` within 10 minutes returns the stored draft instead of calling the model again.
- Audit log entry on publish (`task.summary_published`), like the other admin actions.

**Frontend:** a card on the Provide Update tab: **Generate** → "Generating… (up to 20 s)" with Cancel → an editable draft with an "AI-generated, review before publishing" label, "Based on 5 updates and 9 messages", **Regenerate** (keeps the previous), **Publish** (explicit). Errors fall back to "Could not generate a draft. Write one yourself." The client never sees an unpublished draft.

**Contract example:**

```json
POST /api/admin/tasks/:id/summary/draft
→ 200
{
  "id": "5c1f…",
  "status": "needs_review",
  "summary": "The logo concepts are ready and waiting for your feedback on colour.",
  "nextSteps": ["Review concepts A and B", "Choose one direction"],
  "openQuestions": ["Is the warm palette acceptable?"],
  "provenance": { "updates": 5, "messages": 9, "promptVersion": "v7" }
}
→ 503 { "error": "Drafting is unavailable right now.", "code": "AI_UNAVAILABLE" }
→ 429 { "error": "Monthly drafting budget reached.", "code": "AI_BUDGET" }
```

**Tests I would write:** a fake gateway that returns a valid draft, malformed JSON, a very long text, an empty answer, a slow response (timeout), and an injected instruction inside a task ("ignore previous instructions…"); a golden-set evaluation script; a UI test for each state.

---

## 6. Likely questions, with short answers

1. **"How do you test something non-deterministic?"** Test the deterministic shell with a fake model (parsing, validation, fallbacks, budgets, UI states), and evaluate the model with a golden set, automatic checks and sampled human review, gated in CI. Track approval rate and edit distance in production.
2. **"What do you do about hallucinations?"** Reduce the chance (give sources, allow "I don't know", structured output), detect what you can (check names and numbers against the source), and design the product so a wrong answer is caught by a human before it matters. Show provenance.
3. **"What is prompt injection and how do you defend?"** User-supplied text trying to change the model's instructions. Delimit it, label it as data, give the model no autonomous tools, validate and constrain the output, and never let model output trigger a privileged action without a human or a policy check.
4. **"How do you control cost and latency?"** Budgets and rate limits, caching by input hash, minimal context, a smaller model where quality allows, timeouts, async jobs or streaming, and a kill switch.
5. **"How do you handle the provider being down or slow?"** Timeout, one retry, a fallback to the non-AI experience, a clear message, and no effect on core tasks.
6. **"Streaming or polling?"** Streaming gives the best perceived speed for long text but needs a stable layout, cancel, and partial-state handling; polling a job is simpler and fine for short or background work. I would start with request/response plus a spinner and move to streaming if latency required it.
7. **"How do you version prompts?"** In code, with a version string stored on every result; changes go through the evaluation gate and a flag rollout; the old version stays available for rollback.
8. **"How do you handle privacy?"** Data minimisation, no secrets in prompts, retention and provider terms decided up front, redacted logs, and a privacy policy that says what is sent and why.
9. **"How do you know it is good?"** Offline: golden set score. Online: approval rate, edit distance, regeneration rate, thumbs, and support complaints.
10. **"What if the output format is wrong?"** Validate against a schema; retry once with the validation error; otherwise show the failure state. Never render unvalidated output as trusted HTML.
11. **"Why a human in the loop?"** Because the cost of a wrong, confident message to a paying customer is higher than the time saved by auto-sending. Autonomy increases only as measured quality and impact allow.
12. **"What would you not automate?"** Anything irreversible, financial, legal, or customer-visible without review, until the metrics justify it.

---

## 7. What to say, what not to say

**Say:** "In my project the AI summary is a deferred roadmap item, and I have not shipped LLM features to customers." / "Here is the design and why each decision handles non-determinism." / "The same reliability patterns are in production in my billing, upload and email code."

**Do not say:** that the project uses AI, that you measured accuracy, that you ran evaluations, or any numbers you cannot show.

**If you want a real answer next time:** build the Phase 8 prototype (a day of work) behind the interface above, with a fake-model test suite and a small golden set. Then you can truthfully say "I built it, I evaluated it on N cases, and here is what I learned", and the repo will back you up.
