---
name: task-fields-and-attachments
description: Change the client New task form (fields, drop-down values, template, required rules) or the attachment rules (allowed file types, size limits, storage, downloads). Use for any requirement about tasks, task type, priority, summary, template headings or file uploads on tasks.
---

# Client task fields and attachments

Owner decisions (2026-10-16; do not re-ask): Project Name, Task Type, Priority, Summary required; Details pre-filled with the three template headings; Attachments optional and may include ZIP; client form only (admin form unchanged); admin list has badges, filters and Blocker-first sorting.

Where things live:

- **Values and rules (single source):** `packages/shared/src/schemas/tasks.ts` - `TASK_TYPES`, `TASK_PRIORITIES` (+ labels), `clientTaskSchema`, `TASK_TEMPLATE_HTML`, `ATTACHMENT_LIMITS`, `attachmentKind()`.
- **DB:** `apps/api/src/db/schema.ts` (`task_type`, `task_priority` enums, `tasks.task_type/priority`, `task_files`). Use the `db-change` skill; new enum values need a migration that adds them.
- **API:** `modules/tasks/tasks.service.ts` (`createForClient`, `addAttachmentsForClient`, `attachmentFor`), `tasks.repository.ts` (files, filters, priority ordering), `projects.routes.ts` (`POST /api/projects`, `/:id/attachments`, `GET /api/files/task-files/:id`), `lib/attachments.ts` (extension + first-bytes check, download content types), `lib/imageStore.ts` (disk layout).
- **Web:** `routes/project-new.tsx` (form), `components/ui/SelectField`, `TaskMeta` (badges), `AttachmentList`, `routes/project.tsx`, admin `TaskList.tsx` / `tasks.tsx` / `task.tsx`.

Size limit: one constant, `MAX_UPLOAD_BYTES` (2 MB) in `schemas/tasks.ts`; change it there only (it drives `ATTACHMENT_LIMITS`, `IMAGE_LIMITS`, multer in `middleware/upload.ts` and the browser checks), then update the docs and the oversize test in `admin.db.test.ts`. Caddy's `/api` body cap (25 MB) stays above it.

Admin side: admins cannot create or edit tasks (see the `admin-task-workspace` skill); the same screening (`screenAttachments`/`commitAttachments` in `tasks.service.ts`) is used for client attachments and for admin update attachments.

Virus scanning: `lib/virusScan.ts` (ClamAV `INSTREAM` client) is called in `addAttachmentsForClient` for every non-image file before storing; keep it **fail closed** (scanner down → 503, nothing stored) and keep `CLAMAV_HOST` required in production (`config/env.ts`). Tests use the fake scanner in `test/fakes.ts` (`scannerState.down`, EICAR / `ENCRYPTED-TEST-MARKER`). Real check: `npm run services:scan`, wait for healthy, scan the EICAR string (also inside a ZIP) with `createClamdScanner({host:'127.0.0.1', port:3310})`. The drop zone is `components/ui/FileDropzone`.

Adding a file type: add the extension to `ATTACHMENT_LIMITS.fileExtensions`, add its magic-bytes rule and download content type in `lib/attachments.ts`, extend the db test "accepts images, PDF, text and ZIP; refuses fakes". Never serve uploads inline: downloads must stay `Content-Disposition: attachment` + `nosniff`, owner/admin only. Files are not virus-scanned (tell the owner if the rules loosen).

Changing a drop-down: edit the arrays in `schemas/tasks.ts`, the DB enum (migration), the labels, then the e2e `client-task.spec.ts` expectations and `MANUAL_TEST_FLOW.md` §10b.

Then run `document-feature` and `verify-all`.
