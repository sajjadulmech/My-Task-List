# Sub-Tasks Under Main Tasks Design

**Date:** 2026-12-14
**Status:** Approved for planning

## Goal

Add optional lightweight sub-tasks to every main task across the Process Task List app. Main dashboards, boards, and archives continue displaying main tasks only, with an inline dropdown toggle button per task to expand, view, check off, and quick-add sub-tasks directly under the main task row or card.

## Architecture & Data Model (`localBackend.js`)

### Storage Schema
- Add `subtasks: []` to the workspace database (`createEmptyDb()`) and `nextIds.subtask: 1`.
- Each sub-task record:
  - `id` (number)
  - `task_id` (number, foreign key to parent task in `db.tasks`)
  - `user_id` (number)
  - `title` (string, required, max 255 chars)
  - `done` (boolean)
  - `due_date` (string `YYYY-MM-DD` or `null`)
  - `note` (string or `null`, max 1000 chars)
  - `sort_order` (number)
  - `created_at` (ISO timestamp)
  - `updated_at` (ISO timestamp)
  - `completed_at` (ISO timestamp or `null`)
- Backward-compatibility: `loadDb()` and `importWorkspaceBackupJson()` normalize missing `db.subtasks` to `[]` and compute a safe `nextIds.subtask` (`max(id) + 1`) if absent.

### Hydration, Filtering & Metrics
- `createTaskFormatContext(db)` pre-groups `db.subtasks` by `task_id` in a single pass, sorted by `sort_order` ascending then `id` ascending.
- `formatTask(db, task, ctx)` attaches:
  - `subtasks`: formatted array (`id`, `task_id`, `title`, `done`, `due_date`, `due_date_formatted`, `note`, `sort_order`, `created_at`, `updated_at`, `completed_at`, `completed_at_formatted`)
  - `subtask_count`: total count
  - `subtask_done_count`: completed count
- `filterTasks` text search (`q`) checks `subtask.title` and `subtask.note` in addition to parent task fields and progress notes, returning matching parent main tasks.
- KPIs (`handleDashboard`), archive counts (`handleArchive`), and analytics (`handleReports`) continue counting `db.tasks` only so sub-tasks never distort main-task metrics.

### Local API (`api/subtasks.php`)
- Route `api/subtasks.php` in `handleLocalApi`:
  - `POST`: Create a sub-task under `task_id` with `title`, optional `due_date`, optional `note`, optional `done`. Validates title, ownership, and date format; updates parent `task.updated_at`; logs `subtask_added` activity.
  - `PUT` / `PATCH`: Update `done`, `title`, `due_date`, `note`, or `sort_order` on sub-task `id`. Sets/clears `completed_at`, updates parent `task.updated_at`, and logs `subtask_completed`, `subtask_reopened`, or `subtask_updated` activity.
  - `DELETE`: Delete sub-task `id`, update parent `task.updated_at`, and log `subtask_deleted` activity.
- `POST api/tasks.php` accepts an optional `subtasks` array (`[{ title, due_date, note, done }]`) to create initial sub-tasks atomically with a new main task.
- `DELETE api/tasks.php` cascades and removes all `db.subtasks` belonging to the deleted `task_id`.

## UI Design

### Main Dashboard, Boards & History (`views.js`, `utils.js`, `styles.css`)
- All task tables and mobile card lists render **main tasks only** by default.
- Each task displays a compact **sub-task dropdown toggle button** in its `.task-submeta` strip (and in the mobile `.task-card` header/meta area):
  - When `subtask_count > 0`: shows chevron + `Sub-tasks <done>/<total>` (styled with a success tint when `done === total`).
  - When `subtask_count === 0` on active/on-hold boards: shows a subtle `+ Sub-tasks` dropdown pill so every task can expand and add sub-tasks inline. On Completed History, the toggle only appears when `subtask_count > 0`.
- Clicking the dropdown button toggles an inline panel directly below the main task:
  - **Desktop table**: an indented `<tr class="subtask-drawer-row">` with `<td colspan="6">` matching the task's priority border accent.
  - **Mobile cards**: an indented `.subtask-panel` block inside `.task-card`.
- Expanded task IDs are stored in a `Set` across re-renders so toggling checkboxes or adding sub-tasks updates counts and activity without collapsing the open dropdown.
- Inside the expanded panel (active/on-hold):
  - Checklist items with checkbox (`done` toggle), title (strikethrough/muted when done), optional due-date pill (overdue highlighted when `!done` and past due), optional note snippet, and inline edit / delete controls.
  - Inline quick-add form at the bottom of the panel: title input, expandable optional due date + short note inputs, and `Add` button.
- Inside the expanded panel (Completed History): read-only checklist view of archived sub-tasks.

### Add / Edit Task Modal (`openTaskFormModal` in `modals.js`)
- Adds an optional **Sub-tasks** builder section to create, edit, toggle, or remove sub-tasks while creating or editing a main task.
- Modal edits to the sub-task list are staged locally until **Create Task** or **Save Changes** is submitted; **Cancel** discards unsaved changes.

### Task Detail Drawer (`openTaskDetailDrawer` in `modals.js`)
- Adds a live **Sub-tasks** checklist section (`done/total`) above the Progress Notes / Activity History tabs with check/uncheck, inline edit, delete, and quick-add controls.
- Updates immediately via `api/subtasks.php` and refreshes the drawer's Activity History tab and parent board.

### Completion Warning (`openCompleteConfirmModal` in `modals.js`)
- When marking a main task as Done while `subtask_count > subtask_done_count`, displays an amber warning note stating how many sub-tasks are still pending, while still allowing completion and preserving all sub-tasks.

## Export, Backup & Cache (`localBackend.js`, `sw.js`)
- JSON Backup/Restore includes `db.subtasks` automatically.
- CSV Export appends a `Subtasks` column (e.g., `2/4: [x] Step 1; [ ] Step 2`) after existing columns.
- Bump `CACHE_NAME` in `sw.js` (and asset version query strings in `index.html` / `sw.js`) so cached clients receive the update.

## Workspace Sync & Verification
- Keep both the workspace root and `My Task List/` GitHub repository synchronized with identical file hashes.
- Automated verification:
  - Unit/integration script (Node) testing `localBackend.js` sub-task CRUD, search, cascade delete, JSON backup backward-compatibility, and CSV export.
  - End-to-end UI verification in a headless browser against a local static server covering the inline dropdown toggle, quick-add, checkbox toggle, Task Modal staging, Detail Drawer live updates, and Mark as Done warning.
