---
name: admin-task-workspace
description: Change the admin's task page (the three tabs Client Task / Provide Update / Chat with the client), update attachments, the status/progress/due-date form, or the unread-chat badge. Use for any requirement about what admins can see or do on a client's task.
---

# Admin task page

Owner decisions (2026-10-16; do not re-ask): admins **cannot create tasks** and **cannot edit what the client wrote** (Client Task is read-only and shown as titled readable text, never inputs (`TaskRequirement variant="readable"`; the client's Details tab keeps the read-only fields); History uses `Timeline titled`; the client's attachments and images can be viewed and downloaded); four tabs (Client Task / Provide Update / **History** / Chat) opening on **Client Task**; the update form has **one button** and the **Internal note** checkbox is **on by default** (button = Save draft; unticked = Post update, which emails the client); History lists every posted (non-internal) update with links and attachments; **Provide Update** is a single form: **Status, Progress, Due date first** (no Save status button; sent with the form), then the update with **per-update attachments** (same types, 2 MB limit, content checks and ClamAV scan as client uploads) ; a new client message shows as a badge on the **Chat with the client** tab.

Where things live:

- **Web:** `routes/admin/task.tsx` (`AdminTaskView`: tabs, unread polling, delete), `components/projects/TaskRequirement.tsx` (the read-only view, shared with the client's Details tab), `components/admin/UpdatesPanel.tsx` (form, links, drop zone, timeline), `components/admin/TaskStatusFields.tsx`, `components/projects/Timeline.tsx` (shows each update's images/files), `components/ui/Tabs` (`badge`), `ImageGallery` (`downloadable`), `lib/attachmentPicker.ts`, `components/ui/FileList`.
- **API:** `modules/admin/admin.routes.ts` (`PATCH /tasks/:id/status`, `POST /tasks/:id/updates` JSON or multipart `attachments`, `GET …/messages/unread`, `POST …/messages/seen`), `modules/tasks/tasks.service.ts` (`updateProgress`, `addUpdate`, `screenAttachments` / `discard` / `commitAttachments`, `unreadChatForAdmin`, `markChatSeenForAdmin`, internal-note rule in `imagePathFor` / `attachmentFor`), `tasks.repository.ts` (`updateProgress`, `countUnreadChatForTeam`, `findImage/findFile` with `updateInternal`).
- **DB:** `task_images.update_id`, `task_files.update_id` (null = the client's own attachment), `tasks.chat_team_seen_at` (use the `db-change` skill).

Rules to keep: the API, not the screen, enforces "admins never change client-written fields" (`taskProgressSchema` only allows status/progress/dueDate; extra fields are ignored); an update with any refused file is not posted and its prepared images are discarded; attachments on an internal note must never be served to the client; keep `onIncoming` / `markSeen` callbacks stable (`useCallback`) or the chat polling restarts every render.

Tests: the "admin: providing updates on a client task" block in `admin.db.test.ts` (rules, privacy, refusals, unread), `e2e/admin.spec.ts` (whole journey incl. chat badge). Then run `document-feature` and `verify-all`.
