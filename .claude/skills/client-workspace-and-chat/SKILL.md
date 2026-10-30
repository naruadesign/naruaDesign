---
name: client-workspace-and-chat
description: Change the client dashboard workspace (two columns, search/sort, the Details / Narua Response / Chat tabs), the one-open-task rule, or the task chat and its emails. Use for any requirement about the client's task list, tabs, Add Task availability, or messages between the client and the team.
---

# Client workspace and task chat

Owner decisions (2026-10-16; do not re-ask): two columns (list with search + sort on the left, selected task on the right); tabs Details (read-only requirement), Narua Response (read-only), Chat; **one task at a time** (any not-Done task blocks Add Task, shown disabled + enforced by the API); chat by polling + email (max one email per side per task per 15 min); chat read-only once Done.

Where things live:

- **Web:** `components/projects/TaskWorkspace.tsx` (layout, search, sort, Add Task), `TaskPanel.tsx` (default tab = Narua Response; the three tabs), `TaskChat.tsx` (polling every 5 s with `?after=`, Enter sends), `components/ui/Tabs`, `lib/taskList.ts` (`filterAndSortTasks`, `hasOpenTask`, `TASK_SORTS`; unit-tested), `routes/dashboard.tsx`, `routes/project.tsx` (redirect), admin chat card in `routes/admin/task.tsx`.
- **API:** `modules/tasks/tasks.service.ts` (`createForClient` rule via `repository.countOpenForUser`; `postMessage`, `listMessagesFor*`), `tasks.repository.ts` (`addMessage`, `listMessages`, `markChatNotified`), `tasks.emails.ts` (`chatFromClient`, `chatFromTeam`), `projects.routes.ts` and `admin.routes.ts` (`/messages`).
- **DB:** `task_messages`, `tasks.chat_notified_client_at/team_at` (use the `db-change` skill for changes).
- **Shared:** `TaskMessage`, `taskMessageSchema` (≤ 2000 chars), `TaskSummary.description/createdAt`.

Close task: `TaskPanel` header button → inline confirmation → `POST /api/projects/:id/close` → `tasks.closeForClient` (Done, 100%, audit, email to owner + admins). The sort control is an icon (`.sort` in `TaskWorkspace`) wrapping an invisible native `<select aria-label="Sort tasks">`; keep it a real select for accessibility.

The admin's side of the chat and the unread badge are in the `admin-task-workspace` skill.

Rules to keep: the API is the authority for the one-task rule and the Done lock (UI only mirrors them); clients only reach their own task's messages (404 otherwise); messages are plain text (never render as HTML); email throttling lives in `postMessage`.

Tests: database tests "allows only one open task at a time" and the "task chat" block in `admin.db.test.ts`; `lib/taskList.test.ts`; browser tests `e2e/client-task.spec.ts` and `e2e/admin.spec.ts`. Then run `document-feature` and `verify-all`. Real-time (WebSockets) would need Caddy/proxy and server changes: ask the owner first.

## Live updates (WebSocket)

**Live updates (WebSocket, `/api/ws`):** new chat messages and a **typing indicator** arrive instantly. The socket carries only small signals (`task-message`, `typing`); the browser then reads the data through the normal REST routes, so permissions and what each side sees stay in one place. API: `apps/api/src/modules/realtime/realtime.ts` (`ws` library, attached to the API's HTTP server by `server.ts`; checks `Origin` against `APP_URL` and the session cookie via `session.authenticate`; subscribe only to a task you own or as an admin (`tasks.chatSideFor`); max 5 sockets per user, 10 tasks per socket, 1 KB messages, flood limit, heartbeat, session re-check every 5 min). `tasks.service.postMessage` calls `realtime.publishMessage`. Web: `lib/realtime.ts` (one shared socket, auto-reconnect with backoff, `watchTask`, `sendTyping`, `useRealtimeConnected`), used by `TaskChat` and the admin unread badge. **Polling is the fallback**: 5 s without the socket, once a minute as a safety net with it, and an immediate catch-up when the socket (re)opens. In-memory hub: right for the one API container; a second API instance would need Redis or Postgres LISTEN/NOTIFY. Caddy proxies the upgrade as-is. Not logged: message text (only open/close/subscribe in `[realtime]`).

Tests: `modules/realtime/realtime.test.ts` (real HTTP server + `ws` client with stubbed auth) and the live/typing assertions in `e2e/admin.spec.ts`. Dev: the Vite proxy has `ws: true` for `/api`. The CSP has `connect-src 'self'`, which modern browsers apply to same-origin `wss:`; if one does not, the chat simply stays on polling.
