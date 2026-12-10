/**
 * Authentication Gate, Task Create/Edit Modal, Quick Note Modal,
 * Task Detail/Notes Slide-Over Drawer, and Confirmation Dialogs.
 */

import { apiRequest, clearRememberedLogin, getRememberedLogin, resetLocalWorkspace } from './api.js';
import {
    escapeHtml,
    ICONS,
    normalizePriorityValue,
    priorityBadgeHtml,
    PRIORITY_LEVELS,
    PRIORITY_META,
    statusBadgeHtml,
    todayYmd,
    showToast,
} from './utils.js';

function openModalShell(html, { small = false, onMount = null } = {}) {
    const root = document.getElementById('modal-root');
    if (!root) return () => {};

    root.innerHTML = `<div class="modal ${small ? 'modal--sm' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');

    const close = () => {
        root.classList.add('hidden');
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML = '';
        document.removeEventListener('keydown', onKey);
    };

    const onKey = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            close();
        }
    };

    root.onclick = (e) => {
        if (e.target === root) close();
    };
    document.addEventListener('keydown', onKey);

    root.querySelectorAll('[data-modal-close]').forEach((btn) => {
        btn.addEventListener('click', close);
    });

    if (onMount) onMount(root, close);
    return close;
}

export function renderAuthScreen({ needsSetup, settings, onAuthenticated, onResetWorkspace }) {
    const container = document.getElementById('auth-screen');
    if (!container) return;

    const appTitle = settings?.app_title || 'My Process Task List';
    const appTz = settings?.app_timezone || 'Asia/Dhaka';

    if (needsSetup) {
        container.innerHTML = `
            <section class="auth-card">
                <div class="brand-mark brand-mark--lg" aria-hidden="true">
                    <img src="./assets/img/logo.png" alt="" width="48" height="48">
                </div>
                <h1 class="auth-title">Create Your Workspace Account</h1>
                <p class="auth-subtitle">First-time setup for your personal engineering &amp; process task tracker. All data stays private in your browser.</p>
                <div id="auth-error" class="alert alert--danger hidden" role="alert"></div>
                <form id="setup-form" class="auth-form" novalidate>
                    <div class="field--row">
                        <div class="field">
                            <label class="field__label" for="setup-username">Username<span class="field__required">*</span></label>
                            <input class="input" id="setup-username" name="username" type="text" autocomplete="username" placeholder="e.g. walton.eng" required>
                        </div>
                        <div class="field">
                            <label class="field__label" for="setup-display-name">Display Name</label>
                            <input class="input" id="setup-display-name" name="display_name" type="text" autocomplete="name" placeholder="e.g. Process Lead">
                        </div>
                    </div>
                    <div class="field">
                        <label class="field__label" for="setup-title">Workspace Name</label>
                        <input class="input" id="setup-title" name="app_title" type="text" value="${escapeHtml(appTitle)}">
                    </div>
                    <div class="field">
                        <label class="field__label" for="setup-timezone">Timezone (for Completion Month Archive)</label>
                        <select class="select" id="setup-timezone" name="timezone">
                            <option value="Asia/Dhaka" ${appTz === 'Asia/Dhaka' ? 'selected' : ''}>Asia/Dhaka (UTC+06:00)</option>
                            <option value="UTC" ${appTz === 'UTC' ? 'selected' : ''}>UTC</option>
                            <option value="Asia/Kolkata">Asia/Kolkata (UTC+05:30)</option>
                            <option value="Asia/Singapore">Asia/Singapore (UTC+08:00)</option>
                            <option value="Europe/London">Europe/London</option>
                            <option value="America/New_York">America/New_York</option>
                        </select>
                    </div>
                    <div class="field">
                        <label class="field__label" for="setup-password">Password (min 8 characters)<span class="field__required">*</span></label>
                        <div class="password-wrap">
                            <input class="input" id="setup-password" name="password" type="password" autocomplete="new-password" minlength="8" required>
                            <button type="button" class="password-toggle" data-toggle-pass="setup-password" aria-label="Show password">${ICONS.eye}</button>
                        </div>
                    </div>
                    <div class="field">
                        <label class="field__label" for="setup-confirm">Confirm Password<span class="field__required">*</span></label>
                        <div class="password-wrap">
                            <input class="input" id="setup-confirm" name="confirm_password" type="password" autocomplete="new-password" minlength="8" required>
                            <button type="button" class="password-toggle" data-toggle-pass="setup-confirm" aria-label="Show confirm password">${ICONS.eye}</button>
                        </div>
                    </div>
                    <label class="auth-checkbox" for="setup-load-sample">
                        <input type="checkbox" id="setup-load-sample" name="load_sample" value="1">
                        <span>Preload sample engineering &amp; process tasks</span>
                    </label>
                    <button id="setup-submit-btn" type="submit" class="btn btn--primary btn--full">Create Account &amp; Open Dashboard</button>
                </form>
            </section>
        `;
    } else {
        const remembered = getRememberedLogin();
        container.innerHTML = `
            <section class="auth-card">
                <div class="brand-mark brand-mark--lg" aria-hidden="true">
                    <img src="./assets/img/logo.png" alt="" width="48" height="48">
                </div>
                <h1 class="auth-title">${escapeHtml(appTitle)}</h1>
                <p class="auth-subtitle">Sign in to manage active projects and monthly task history.</p>
                <div id="auth-error" class="alert alert--danger hidden" role="alert"></div>
                <form id="login-form" class="auth-form" novalidate>
                    <div class="field">
                        <label class="field__label" for="login-username">Username<span class="field__required">*</span></label>
                        <input class="input" id="login-username" name="username" type="text" autocomplete="username" placeholder="SajjadME13" value="${escapeHtml(remembered?.username || '')}" required autofocus>
                    </div>
                    <div class="field">
                        <label class="field__label" for="login-password">Password<span class="field__required">*</span></label>
                        <div class="password-wrap">
                            <input class="input" id="login-password" name="password" type="password" autocomplete="current-password" value="${escapeHtml(remembered?.password || '')}" required>
                            <button type="button" class="password-toggle" data-toggle-pass="login-password" aria-label="Show password">${ICONS.eye}</button>
                        </div>
                    </div>
                    <label class="auth-checkbox" for="login-remember">
                        <input type="checkbox" id="login-remember" name="remember_password" value="1" ${remembered ? 'checked' : ''}>
                        <span>Remember password</span>
                    </label>
                    <button id="login-submit-btn" type="submit" class="btn btn--primary btn--full">Sign In</button>
                    <button id="reset-workspace-btn" type="button" class="btn btn--ghost btn--xs" style="align-self:center;margin-top:4px;color:var(--ink-muted);">Reset local browser workspace</button>
                </form>
            </section>
        `;
    }

    container.querySelectorAll('[data-toggle-pass]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-toggle-pass');
            const input = document.getElementById(targetId);
            if (!input) return;
            const showing = input.type === 'text';
            input.type = showing ? 'password' : 'text';
            btn.innerHTML = showing ? ICONS.eye : ICONS.eyeOff;
            btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
        });
    });

    container.querySelector('#reset-workspace-btn')?.addEventListener('click', () => {
        if (window.confirm('Reset local browser data? This clears locally stored tasks/notes and restores your default account settings.')) {
            resetLocalWorkspace();
            showToast('Local workspace reset to default.', 'info');
            if (onResetWorkspace) onResetWorkspace();
        }
    });

    container.querySelector('#login-remember')?.addEventListener('change', (e) => {
        if (!e.target.checked) {
            clearRememberedLogin();
        }
    });

    const errBox = container.querySelector('#auth-error');
    const showError = (msg) => {
        errBox.textContent = msg;
        errBox.classList.remove('hidden');
    };

    const form = container.querySelector('form');
    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        errBox.classList.add('hidden');
        const fd = new FormData(form);
        const payload = Object.fromEntries(fd.entries());
        if (needsSetup) {
            payload.load_sample = Boolean(form.querySelector('#setup-load-sample')?.checked);
        } else {
            payload.remember_password = Boolean(form.querySelector('#login-remember')?.checked);
        }
        const submitBtn = form.querySelector('button[type="submit"]');
        const prevText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = needsSetup ? 'Creating Account...' : 'Signing In...';

        try {
            const action = needsSetup ? 'setup' : 'login';
            const res = await apiRequest(`api/auth.php?action=${action}`, {
                method: 'POST',
                body: payload,
            });
            onAuthenticated(res.user);
        } catch (err) {
            showError(err.message);
            submitBtn.disabled = false;
            submitBtn.textContent = prevText;
        }
    });
}

export function openTaskFormModal({
    task = null,
    categories = [],
    timezone = 'Asia/Dhaka',
    defaultStatus = 'Not Started',
    onSaved,
}) {
    const isEdit = Boolean(task);
    const isCompleted = isEdit && task.status === 'Completed';
    const currentPriority = normalizePriorityValue(task?.priority) || 'Regular';
    const currentStatus = task?.status && task.status !== 'Completed' ? task.status : defaultStatus;

    const catOptions = [`<option value="">— No Category —</option>`]
        .concat(
            categories.map(
                (c) =>
                    `<option value="${c.id}" ${Number(task?.category_id) === Number(c.id) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
            )
        )
        .join('');

    const html = `
        <div class="modal__header">
            <h2 class="modal__title">${isEdit ? 'Edit Task' : 'Add New Task'}</h2>
            <button type="button" class="icon-btn" data-modal-close aria-label="Close modal">${ICONS.close}</button>
        </div>
        <form id="task-modal-form">
            <div class="modal__body">
                <div id="task-form-error" class="alert alert--danger hidden" role="alert"></div>

                <div class="field">
                    <label class="field__label" for="tf-title">Task Name<span class="field__required">*</span></label>
                    <input class="input" id="tf-title" name="title" type="text" maxlength="255" placeholder="e.g. Double Flaring of Service Pipe" value="${escapeHtml(task?.title || '')}" required>
                </div>

                <div class="field">
                    <span class="field__label">Priority (Rank)</span>
                    <div class="priority-toggle">
                        ${PRIORITY_LEVELS.map((level) => {
                            const id = `tf-prio-${level.toLowerCase()}`;
                            const meta = PRIORITY_META[level];
                            return `
                                <div class="priority-option">
                                    <input type="radio" id="${id}" name="priority" value="${level}" ${currentPriority === level ? 'checked' : ''}>
                                    <label for="${id}" data-prio="${level}"><span class="badge__dot" style="background:${meta.dotColor};"></span>${level}</label>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>

                <div class="field--row">
                    <div class="field">
                        <label class="field__label" for="tf-status">Status</label>
                        ${
                            isCompleted
                                ? `<div style="padding-top:6px;">${statusBadgeHtml('Completed')} <span class="field__hint">(Reopen to change)</span></div>`
                                : `<select class="select" id="tf-status" name="status">
                                    <option value="Not Started" ${currentStatus === 'Not Started' ? 'selected' : ''}>Not Started</option>
                                    <option value="In Progress" ${currentStatus === 'In Progress' ? 'selected' : ''}>In Progress</option>
                                    <option value="On Hold" ${currentStatus === 'On Hold' ? 'selected' : ''}>On Hold</option>
                                  </select>`
                        }
                    </div>
                    <div class="field">
                        <label class="field__label" for="tf-category">Category (Optional)</label>
                        <select class="select" id="tf-category" name="category_id">${catOptions}</select>
                    </div>
                </div>

                <div class="field--row">
                    <div class="field">
                        <div class="field__label-row">
                            <label class="field__label" for="tf-start-date">Start Date</label>
                            <div class="field__label-actions">
                                <button type="button" class="btn btn--ghost btn--xs" id="tf-today-btn">Today</button>
                                <button type="button" class="btn btn--ghost btn--xs" id="tf-clear-start-btn">Clear</button>
                            </div>
                        </div>
                        <input class="input" id="tf-start-date" name="start_date" type="date" value="${escapeHtml(task?.start_date || '')}">
                    </div>
                    <div class="field">
                        <div class="field__label-row">
                            <label class="field__label" for="tf-due-date">Due Date (Optional)</label>
                        </div>
                        <input class="input" id="tf-due-date" name="due_date" type="date" value="${escapeHtml(task?.due_date || '')}">
                    </div>
                </div>

                <div class="field">
                    <label class="field__label" for="tf-description">Engineering Scope / Details (Optional)</label>
                    <textarea class="textarea" id="tf-description" name="description" rows="2" placeholder="Technical parameters, specification limits, or stakeholders...">${escapeHtml(task?.description || '')}</textarea>
                </div>

                ${
                    !isEdit
                        ? `<div class="field">
                            <label class="field__label" for="tf-note">Initial Progress Note (Optional)</label>
                            <textarea class="textarea" id="tf-note" name="initial_note" rows="2" placeholder="Current status note, e.g. Waiting for samples..."></textarea>
                            <span class="field__hint">Creates the first timestamped entry in the task's update log.</span>
                           </div>`
                        : `<div class="alert alert--info">To add new progress updates without overwriting earlier notes, use <strong>+ Note</strong> or <strong>View Details</strong>.</div>`
                }
            </div>
            <div class="modal__footer">
                <button type="button" class="btn btn--secondary" data-modal-close>Cancel</button>
                <button type="submit" id="tf-submit-btn" class="btn btn--primary">${isEdit ? 'Save Changes' : 'Create Task'}</button>
            </div>
        </form>
    `;

    openModalShell(html, {
        onMount: (root, close) => {
            const titleEl = root.querySelector('#tf-title');
            titleEl?.focus();

            const startEl = root.querySelector('#tf-start-date');
            root.querySelector('#tf-today-btn')?.addEventListener('click', () => {
                if (startEl) startEl.value = todayYmd(timezone);
            });
            root.querySelector('#tf-clear-start-btn')?.addEventListener('click', () => {
                if (startEl) startEl.value = '';
            });

            const form = root.querySelector('#task-modal-form');
            const errBox = root.querySelector('#task-form-error');
            const submitBtn = root.querySelector('#tf-submit-btn');

            form?.addEventListener('submit', async (e) => {
                e.preventDefault();
                errBox.classList.add('hidden');
                const fd = new FormData(form);
                const payload = {
                    title: fd.get('title') || '',
                    priority: fd.get('priority') || 'Regular',
                    category_id: fd.get('category_id') || null,
                    start_date: fd.get('start_date') || '',
                    due_date: fd.get('due_date') || '',
                    description: fd.get('description') || '',
                };

                if (!isCompleted && fd.has('status')) {
                    payload.status = fd.get('status');
                }
                if (!isEdit) {
                    payload.initial_note = fd.get('initial_note') || '';
                } else {
                    payload.id = task.id;
                }

                submitBtn.disabled = true;
                submitBtn.textContent = isEdit ? 'Saving...' : 'Creating...';

                try {
                    const res = await apiRequest('api/tasks.php', {
                        method: isEdit ? 'PUT' : 'POST',
                        body: payload,
                    });
                    close();
                    showToast(res.message || (isEdit ? 'Task updated.' : 'Task created.'), 'success');
                    if (onSaved) onSaved(res.task);
                } catch (err) {
                    errBox.textContent = err.message;
                    errBox.classList.remove('hidden');
                    submitBtn.disabled = false;
                    submitBtn.textContent = isEdit ? 'Save Changes' : 'Create Task';
                }
            });
        },
    });
}

export function openQuickNoteModal({ task, onAdded }) {
    const html = `
        <div class="modal__header">
            <h2 class="modal__title">Add Progress Update</h2>
            <button type="button" class="icon-btn" data-modal-close aria-label="Close modal">${ICONS.close}</button>
        </div>
        <form id="quick-note-form">
            <div class="modal__body">
                <div>
                    <div style="font-weight:700;color:var(--ink-primary);margin-bottom:6px;overflow-wrap:anywhere;">${escapeHtml(task.title)}</div>
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                        ${priorityBadgeHtml(task.priority)}
                        ${statusBadgeHtml(task.status)}
                    </div>
                </div>
                ${
                    task.latest_note
                        ? `<div class="task-card__note">
                            <div style="font-size:11.5px;font-weight:700;color:var(--ink-muted);margin-bottom:3px;">LATEST EXISTING NOTE</div>
                            <div>${escapeHtml(task.latest_note)}</div>
                           </div>`
                        : ''
                }
                <div id="qn-error" class="alert alert--danger hidden" role="alert"></div>
                <div class="field">
                    <label class="field__label" for="qn-content">New Timestamped Note<span class="field__required">*</span></label>
                    <textarea class="textarea" id="qn-content" name="content" rows="4" placeholder="Write your update (previous notes remain preserved)..." required></textarea>
                </div>
            </div>
            <div class="modal__footer">
                <button type="button" class="btn btn--secondary" data-modal-close>Cancel</button>
                <button type="submit" id="qn-submit-btn" class="btn btn--primary">Save Update</button>
            </div>
        </form>
    `;

    openModalShell(html, {
        small: true,
        onMount: (root, close) => {
            const textarea = root.querySelector('#qn-content');
            textarea?.focus();
            const errBox = root.querySelector('#qn-error');
            const submitBtn = root.querySelector('#qn-submit-btn');

            root.querySelector('#quick-note-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                errBox.classList.add('hidden');
                const content = textarea.value.trim();
                if (!content) {
                    errBox.textContent = 'Please enter a progress update.';
                    errBox.classList.remove('hidden');
                    textarea.focus();
                    return;
                }

                submitBtn.disabled = true;
                submitBtn.textContent = 'Saving...';

                try {
                    const res = await apiRequest('api/notes.php', {
                        method: 'POST',
                        body: { task_id: task.id, content },
                    });
                    close();
                    showToast('Progress update appended.', 'success');
                    if (onAdded) onAdded(res.note);
                } catch (err) {
                    errBox.textContent = err.message;
                    errBox.classList.remove('hidden');
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Save Update';
                }
            });
        },
    });
}

export function openCompleteConfirmModal({ task, currentMonthLabel, onConfirmed }) {
    const html = `
        <div class="modal__header">
            <h2 class="modal__title">Mark Task as Completed</h2>
            <button type="button" class="icon-btn" data-modal-close aria-label="Close dialog">${ICONS.close}</button>
        </div>
        <div class="modal__body">
            <p style="margin:0;color:var(--ink-secondary);">
                Mark <strong>${escapeHtml(task.title)}</strong> as completed?
            </p>
            <div class="alert alert--success">
                This task will be removed from Active Tasks and automatically archived under <strong>${escapeHtml(currentMonthLabel || 'this month')}</strong>. Its original Start Date and all progress notes remain preserved.
            </div>
        </div>
        <div class="modal__footer">
            <button type="button" class="btn btn--secondary" data-modal-close>Cancel</button>
            <button type="button" id="confirm-complete-btn" class="btn btn--success">${ICONS.check}<span>Mark as Done</span></button>
        </div>
    `;

    openModalShell(html, {
        small: true,
        onMount: (root, close) => {
            const btn = root.querySelector('#confirm-complete-btn');
            btn?.focus();
            btn?.addEventListener('click', async () => {
                btn.disabled = true;
                btn.textContent = 'Archiving...';
                try {
                    const res = await apiRequest('api/tasks.php?action=complete', {
                        method: 'POST',
                        body: { id: task.id },
                    });
                    close();
                    showToast(res.message || 'Task completed and archived.', 'success');
                    if (onConfirmed) onConfirmed(res.task);
                } catch (err) {
                    showToast(err.message, 'error');
                    btn.disabled = false;
                    btn.innerHTML = `${ICONS.check}<span>Mark as Done</span>`;
                }
            });
        },
    });
}

export function openReopenConfirmModal({ task, onConfirmed }) {
    const prev = task.status_before_complete || 'In Progress';
    const html = `
        <div class="modal__header">
            <h2 class="modal__title">Reopen Completed Task</h2>
            <button type="button" class="icon-btn" data-modal-close aria-label="Close dialog">${ICONS.close}</button>
        </div>
        <div class="modal__body">
            <p style="margin:0;color:var(--ink-secondary);">
                Return <strong>${escapeHtml(task.title)}</strong> from <strong>${escapeHtml(task.completed_month_label || 'History')}</strong> back to Active Tasks?
            </p>
            <div class="field">
                <label class="field__label" for="reopen-status-select">Restore Active Status As</label>
                <select class="select" id="reopen-status-select">
                    <option value="In Progress" ${prev === 'In Progress' ? 'selected' : ''}>In Progress</option>
                    <option value="Not Started" ${prev === 'Not Started' ? 'selected' : ''}>Not Started</option>
                    <option value="On Hold" ${prev === 'On Hold' ? 'selected' : ''}>On Hold</option>
                </select>
                <span class="field__hint">All previous notes, original start date, and completion/reopen history remain intact.</span>
            </div>
        </div>
        <div class="modal__footer">
            <button type="button" class="btn btn--secondary" data-modal-close>Cancel</button>
            <button type="button" id="confirm-reopen-btn" class="btn btn--primary">${ICONS.rotateCcw}<span>Reopen Task</span></button>
        </div>
    `;

    openModalShell(html, {
        small: true,
        onMount: (root, close) => {
            const btn = root.querySelector('#confirm-reopen-btn');
            const select = root.querySelector('#reopen-status-select');
            btn?.addEventListener('click', async () => {
                btn.disabled = true;
                btn.textContent = 'Reopening...';
                try {
                    const res = await apiRequest('api/tasks.php?action=reopen', {
                        method: 'POST',
                        body: { id: task.id, status: select.value },
                    });
                    close();
                    showToast(res.message || 'Task reopened.', 'success');
                    if (onConfirmed) onConfirmed(res.task);
                } catch (err) {
                    showToast(err.message, 'error');
                    btn.disabled = false;
                    btn.innerHTML = `${ICONS.rotateCcw}<span>Reopen Task</span>`;
                }
            });
        },
    });
}

export function openDeleteConfirmModal({ task, onDeleted }) {
    const html = `
        <div class="modal__header">
            <h2 class="modal__title">Delete Task Permanently</h2>
            <button type="button" class="icon-btn" data-modal-close aria-label="Close dialog">${ICONS.close}</button>
        </div>
        <div class="modal__body">
            <div class="alert alert--danger">
                <strong>Warning:</strong> Permanently deleting <strong>${escapeHtml(task.title)}</strong> will remove this task and its entire progress note &amp; activity history. This cannot be undone.
            </div>
        </div>
        <div class="modal__footer">
            <button type="button" class="btn btn--secondary" data-modal-close>Cancel</button>
            <button type="button" id="confirm-delete-btn" class="btn btn--danger">${ICONS.trash}<span>Delete Permanently</span></button>
        </div>
    `;

    openModalShell(html, {
        small: true,
        onMount: (root, close) => {
            const btn = root.querySelector('#confirm-delete-btn');
            btn?.addEventListener('click', async () => {
                btn.disabled = true;
                btn.textContent = 'Deleting...';
                try {
                    await apiRequest(`api/tasks.php?id=${encodeURIComponent(task.id)}`, {
                        method: 'DELETE',
                    });
                    close();
                    showToast('Task permanently deleted.', 'success');
                    if (onDeleted) onDeleted(task.id);
                } catch (err) {
                    showToast(err.message, 'error');
                    btn.disabled = false;
                    btn.innerHTML = `${ICONS.trash}<span>Delete Permanently</span>`;
                }
            });
        },
    });
}

export async function openTaskDetailDrawer({ taskId, currentMonthLabel, categories, timezone, onChanged }) {
    const root = document.getElementById('drawer-root');
    if (!root) return;

    const close = () => {
        root.classList.add('hidden');
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML = '';
        document.removeEventListener('keydown', onKey);
    };

    const onKey = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            close();
        }
    };

    root.innerHTML = `
        <aside class="drawer" role="dialog" aria-modal="true" aria-label="Task Details">
            <div class="drawer__header">
                <div><span class="badge badge--not-started">Loading...</span></div>
                <button type="button" class="icon-btn" data-drawer-close aria-label="Close details">${ICONS.close}</button>
            </div>
            <div class="drawer__body"><p class="empty-state__desc">Loading task details and activity log...</p></div>
        </aside>
    `;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');
    root.onclick = (e) => {
        if (e.target === root) close();
    };
    root.querySelector('[data-drawer-close]')?.addEventListener('click', close);
    document.addEventListener('keydown', onKey);

    let activeTab = 'notes';

    const loadAndRender = async () => {
        try {
            const data = await apiRequest(`api/tasks.php?id=${encodeURIComponent(taskId)}`);
            const t = data.task;
            const notes = data.notes || [];
            const activities = data.activities || [];
            const isCompleted = t.status === 'Completed';

            const dotClass = (evType) => {
                if (evType === 'completed') return 'activity-entry__dot--completed';
                if (evType === 'reopened') return 'activity-entry__dot--reopened';
                if (evType === 'note_added') return 'activity-entry__dot--note';
                return '';
            };

            const renderNotesTab = () => {
                if (notes.length === 0) {
                    return `<p class="empty-state__desc" style="text-align:left;padding:8px 0;">No progress notes recorded yet. Add your first timestamped update above.</p>`;
                }
                return `<div class="timeline-list">${notes
                    .map(
                        (n) => `
                    <article class="note-entry">
                        <div class="note-entry__time">${escapeHtml(n.created_at_formatted)}</div>
                        <div class="note-entry__text">${escapeHtml(n.content)}</div>
                    </article>`
                    )
                    .join('')}</div>`;
            };

            const renderActivityTab = () => {
                if (activities.length === 0) {
                    return `<p class="empty-state__desc" style="text-align:left;padding:8px 0;">No activity entries recorded.</p>`;
                }
                return `<div class="timeline-list">${activities
                    .map(
                        (a) => `
                    <div class="activity-entry">
                        <span class="activity-entry__dot ${dotClass(a.event_type)}" aria-hidden="true"></span>
                        <div style="min-width:0;">
                            <div class="activity-entry__summary">${escapeHtml(a.summary)}</div>
                            ${a.new_value && a.event_type === 'note_added' ? `<div class="activity-entry__detail">"${escapeHtml(a.new_value)}"</div>` : ''}
                            <div class="activity-entry__time">${escapeHtml(a.created_at_formatted)}</div>
                        </div>
                    </div>`
                    )
                    .join('')}</div>`;
            };

            root.innerHTML = `
                <aside class="drawer" role="dialog" aria-modal="true" aria-label="${escapeHtml(t.title)}">
                    <div class="drawer__header">
                        <div style="min-width:0;flex:1;">
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                                ${priorityBadgeHtml(t.priority)}
                                ${statusBadgeHtml(t.status)}
                                ${t.category_name ? `<span class="category-tag">${escapeHtml(t.category_name)}</span>` : ''}
                            </div>
                            <h2 class="drawer__title">${escapeHtml(t.title)}</h2>
                        </div>
                        <button type="button" class="icon-btn" data-drawer-close aria-label="Close details">${ICONS.close}</button>
                    </div>
                    <div class="drawer__body">
                        <div class="drawer__actions-bar">
                            ${
                                isCompleted
                                    ? `<button type="button" class="btn btn--primary btn--sm" id="dr-reopen-btn">${ICONS.rotateCcw}<span>Reopen Task</span></button>`
                                    : `<button type="button" class="btn btn--success btn--sm" id="dr-complete-btn">${ICONS.check}<span>Mark as Done</span></button>`
                            }
                            <button type="button" class="btn btn--secondary btn--sm" id="dr-edit-btn">${ICONS.edit}<span>Edit Task</span></button>
                            <button type="button" class="btn btn--danger-outline btn--sm" id="dr-delete-btn">${ICONS.trash}<span>Delete</span></button>
                        </div>

                        <div class="detail-meta-grid">
                            <div>
                                <div class="detail-meta-item__label">Start Date</div>
                                <div class="detail-meta-item__val">${escapeHtml(t.start_date_formatted || 'Not set')}</div>
                            </div>
                            <div>
                                <div class="detail-meta-item__label">Due Date</div>
                                <div class="detail-meta-item__val">${escapeHtml(t.due_date_formatted || 'Not set')}</div>
                            </div>
                            ${
                                isCompleted
                                    ? `<div>
                                        <div class="detail-meta-item__label">Completed On</div>
                                        <div class="detail-meta-item__val" style="color:var(--green-ink);">${escapeHtml(t.completed_at_formatted || '—')}</div>
                                       </div>
                                       <div>
                                        <div class="detail-meta-item__label">Archive Month</div>
                                        <div class="detail-meta-item__val">${escapeHtml(t.completed_month_label || '—')}</div>
                                       </div>`
                                    : `<div>
                                        <div class="detail-meta-item__label">Created</div>
                                        <div class="detail-meta-item__val">${escapeHtml(t.created_at_formatted || '—')}</div>
                                       </div>
                                       <div>
                                        <div class="detail-meta-item__label">Last Updated</div>
                                        <div class="detail-meta-item__val">${escapeHtml(t.updated_at_formatted || '—')}</div>
                                       </div>`
                            }
                        </div>

                        ${
                            t.description
                                ? `<div>
                                    <div class="detail-meta-item__label" style="margin-bottom:5px;">Scope / Description</div>
                                    <div class="note-entry__text" style="color:var(--ink-secondary);">${escapeHtml(t.description)}</div>
                                   </div>`
                                : ''
                        }

                        <form id="dr-add-note-form" class="field">
                            <label class="field__label" for="dr-note-input">Add Progress Update</label>
                            <textarea class="textarea" id="dr-note-input" rows="2" placeholder="Append a timestamped progress note..."></textarea>
                            <div style="display:flex;justify-content:flex-end;">
                                <button type="submit" id="dr-note-submit" class="btn btn--primary btn--sm">${ICONS.plus}<span>Add Note</span></button>
                            </div>
                        </form>

                        <div>
                            <div class="tabs-bar" role="tablist">
                                <button type="button" class="tab-btn ${activeTab === 'notes' ? 'is-active' : ''}" data-tab="notes" role="tab" aria-selected="${activeTab === 'notes'}">
                                    Progress Notes (${notes.length})
                                </button>
                                <button type="button" class="tab-btn ${activeTab === 'activity' ? 'is-active' : ''}" data-tab="activity" role="tab" aria-selected="${activeTab === 'activity'}">
                                    Activity History (${activities.length})
                                </button>
                            </div>
                            <div id="dr-tab-panel" style="padding-top:14px;">
                                ${activeTab === 'notes' ? renderNotesTab() : renderActivityTab()}
                            </div>
                        </div>
                    </div>
                </aside>
            `;

            root.querySelectorAll('[data-drawer-close]').forEach((b) => b.addEventListener('click', close));

            root.querySelectorAll('[data-tab]').forEach((tabBtn) => {
                tabBtn.addEventListener('click', () => {
                    activeTab = tabBtn.getAttribute('data-tab');
                    root.querySelectorAll('[data-tab]').forEach((b) => {
                        const sel = b.getAttribute('data-tab') === activeTab;
                        b.classList.toggle('is-active', sel);
                        b.setAttribute('aria-selected', String(sel));
                    });
                    const panel = root.querySelector('#dr-tab-panel');
                    if (panel) {
                        panel.innerHTML = activeTab === 'notes' ? renderNotesTab() : renderActivityTab();
                    }
                });
            });

            root.querySelector('#dr-add-note-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const input = root.querySelector('#dr-note-input');
                const btn = root.querySelector('#dr-note-submit');
                const content = input.value.trim();
                if (!content) {
                    input.focus();
                    return;
                }
                btn.disabled = true;
                btn.textContent = 'Saving...';
                try {
                    await apiRequest('api/notes.php', {
                        method: 'POST',
                        body: { task_id: t.id, content },
                    });
                    showToast('Progress note added.', 'success');
                    await loadAndRender();
                    if (onChanged) onChanged();
                } catch (err) {
                    showToast(err.message, 'error');
                    btn.disabled = false;
                    btn.innerHTML = `${ICONS.plus}<span>Add Note</span>`;
                }
            });

            root.querySelector('#dr-complete-btn')?.addEventListener('click', () => {
                openCompleteConfirmModal({
                    task: t,
                    currentMonthLabel,
                    onConfirmed: () => {
                        close();
                        if (onChanged) onChanged();
                    },
                });
            });

            root.querySelector('#dr-reopen-btn')?.addEventListener('click', () => {
                openReopenConfirmModal({
                    task: t,
                    onConfirmed: () => {
                        close();
                        if (onChanged) onChanged();
                    },
                });
            });

            root.querySelector('#dr-edit-btn')?.addEventListener('click', () => {
                openTaskFormModal({
                    task: t,
                    categories,
                    timezone,
                    onSaved: async () => {
                        await loadAndRender();
                        if (onChanged) onChanged();
                    },
                });
            });

            root.querySelector('#dr-delete-btn')?.addEventListener('click', () => {
                openDeleteConfirmModal({
                    task: t,
                    onDeleted: () => {
                        close();
                        if (onChanged) onChanged();
                    },
                });
            });
        } catch (err) {
            close();
            showToast(err.message, 'error');
        }
    };

    await loadAndRender();
}
