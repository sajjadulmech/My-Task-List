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
    subtaskPanelHtml,
    todayYmd,
    showToast,
} from './utils.js';

export function wireSubtaskPanelEvents(container, { editingSubtaskByTask, updatingSubtaskByTask, onMutated, onUiUpdate }) {
    container.querySelectorAll('[data-subtask-check]').forEach((chk) => {
        chk.addEventListener('change', async () => {
            const subId = Number(chk.getAttribute('data-subtask-check'));
            if (!subId) return;
            const nextDone = chk.checked;
            chk.disabled = true;
            try {
                await apiRequest('api/subtasks.php', {
                    method: 'PUT',
                    body: { id: subId, done: nextDone },
                });
                showToast(nextDone ? 'Sub-task marked done.' : 'Sub-task reopened.', 'success');
                if (onMutated) await onMutated();
            } catch (err) {
                showToast(err.message, 'error');
                chk.checked = !nextDone;
                chk.disabled = false;
            }
        });
    });

    container.querySelectorAll('[data-subtask-opts-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const form = btn.closest('[data-subtask-add-form]');
            const extras = form?.querySelector('.subtask-quick-add__extras');
            if (!extras) return;
            const nowHidden = extras.classList.toggle('hidden');
            btn.setAttribute('aria-expanded', String(!nowHidden));
            if (!nowHidden) {
                extras.querySelector('input[name="note"]')?.focus();
            }
        });
    });

    container.querySelectorAll('[data-subtask-add-form]').forEach((form) => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const taskId = Number(form.getAttribute('data-subtask-add-form'));
            const titleEl = form.querySelector('input[name="title"]');
            const startEl = form.querySelector('input[name="start_date"]');
            const dueEl = form.querySelector('input[name="due_date"]');
            const noteEl = form.querySelector('input[name="note"]');
            const submitBtn = form.querySelector('button[type="submit"]');
            const title = (titleEl?.value || '').trim();
            if (!title) {
                titleEl?.focus();
                return;
            }
            if (submitBtn) submitBtn.disabled = true;
            try {
                await apiRequest('api/subtasks.php', {
                    method: 'POST',
                    body: {
                        task_id: taskId,
                        title,
                        start_date: startEl?.value || '',
                        due_date: dueEl?.value || '',
                        note: noteEl?.value || '',
                    },
                });
                showToast('Sub-task added.', 'success');
                if (onMutated) await onMutated();
            } catch (err) {
                showToast(err.message, 'error');
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    });

    container.querySelectorAll('[data-subtask-update]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const taskId = btn.getAttribute('data-task-id');
            const subId = Number(btn.getAttribute('data-subtask-update'));
            if (!taskId || !subId) return;
            if (updatingSubtaskByTask) {
                if (Number(updatingSubtaskByTask.get(String(taskId))) === subId) {
                    updatingSubtaskByTask.delete(String(taskId));
                } else {
                    updatingSubtaskByTask.set(String(taskId), subId);
                }
            }
            if (editingSubtaskByTask) editingSubtaskByTask.delete(String(taskId));
            if (onUiUpdate) onUiUpdate();
            const textarea = container.querySelector(`[data-subtask-update-form="${subId}"] textarea[name="note"]`);
            if (textarea) {
                textarea.focus();
                textarea.setSelectionRange(textarea.value.length, textarea.value.length);
            }
        });
    });

    container.querySelectorAll('[data-subtask-cancel-update]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const panel = btn.closest('[data-subtask-panel]');
            const taskId = panel?.getAttribute('data-subtask-panel');
            if (taskId && updatingSubtaskByTask) updatingSubtaskByTask.delete(String(taskId));
            if (onUiUpdate) onUiUpdate();
        });
    });

    container.querySelectorAll('[data-subtask-update-form]').forEach((form) => {
        const textarea = form.querySelector('textarea[name="note"]');
        textarea?.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                form.requestSubmit();
            }
        });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const subId = Number(form.getAttribute('data-subtask-update-form'));
            const panel = form.closest('[data-subtask-panel]');
            const taskId = panel?.getAttribute('data-subtask-panel');
            const submitBtn = form.querySelector('button[type="submit"]');
            const note = (textarea?.value || '').trim();
            if (submitBtn) submitBtn.disabled = true;
            try {
                await apiRequest('api/subtasks.php', {
                    method: 'PUT',
                    body: {
                        id: subId,
                        note,
                    },
                });
                if (taskId && updatingSubtaskByTask) updatingSubtaskByTask.delete(String(taskId));
                showToast(note ? 'Sub-task update saved.' : 'Sub-task update cleared.', 'success');
                if (onMutated) await onMutated();
            } catch (err) {
                showToast(err.message, 'error');
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    });

    container.querySelectorAll('[data-subtask-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const taskId = btn.getAttribute('data-task-id');
            const subId = Number(btn.getAttribute('data-subtask-edit'));
            if (!taskId || !subId) return;
            editingSubtaskByTask.set(String(taskId), subId);
            if (updatingSubtaskByTask) updatingSubtaskByTask.delete(String(taskId));
            if (onUiUpdate) onUiUpdate();
            container.querySelector(`[data-subtask-edit-form="${subId}"] input[name="title"]`)?.focus();
        });
    });

    container.querySelectorAll('[data-subtask-cancel-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const panel = btn.closest('[data-subtask-panel]');
            const taskId = panel?.getAttribute('data-subtask-panel');
            if (taskId) editingSubtaskByTask.delete(String(taskId));
            if (onUiUpdate) onUiUpdate();
        });
    });

    container.querySelectorAll('[data-subtask-edit-form]').forEach((form) => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const subId = Number(form.getAttribute('data-subtask-edit-form'));
            const panel = form.closest('[data-subtask-panel]');
            const taskId = panel?.getAttribute('data-subtask-panel');
            const titleEl = form.querySelector('input[name="title"]');
            const startEl = form.querySelector('input[name="start_date"]');
            const dueEl = form.querySelector('input[name="due_date"]');
            const noteEl = form.querySelector('input[name="note"]');
            const submitBtn = form.querySelector('button[type="submit"]');
            const title = (titleEl?.value || '').trim();
            if (!title) {
                titleEl?.focus();
                return;
            }
            if (submitBtn) submitBtn.disabled = true;
            try {
                await apiRequest('api/subtasks.php', {
                    method: 'PUT',
                    body: {
                        id: subId,
                        title,
                        start_date: startEl?.value || '',
                        due_date: dueEl?.value || '',
                        note: noteEl?.value || '',
                    },
                });
                if (taskId) editingSubtaskByTask.delete(String(taskId));
                showToast('Sub-task updated.', 'success');
                if (onMutated) await onMutated();
            } catch (err) {
                showToast(err.message, 'error');
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    });

    container.querySelectorAll('[data-subtask-delete]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const subId = Number(btn.getAttribute('data-subtask-delete'));
            if (!subId) return;
            btn.disabled = true;
            try {
                await apiRequest(`api/subtasks.php?id=${encodeURIComponent(subId)}`, {
                    method: 'DELETE',
                });
                showToast('Sub-task deleted.', 'success');
                if (onMutated) await onMutated();
            } catch (err) {
                showToast(err.message, 'error');
                btn.disabled = false;
            }
        });
    });
}

function createDialogKeyHandler(root, close) {
    return (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            close();
            return;
        }
        if (e.key !== 'Tab') return;
        const dialog = root.querySelector('[role="dialog"]');
        if (!dialog) return;
        const focusables = Array.from(
            dialog.querySelectorAll(
                'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
            )
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
            e.preventDefault();
            first.focus();
        }
    };
}

function openModalShell(html, { small = false, onMount = null } = {}) {
    const root = document.getElementById('modal-root');
    if (!root) return () => {};

    const previousFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.innerHTML = `<div class="modal ${small ? 'modal--sm' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');

    const close = () => {
        root.classList.add('hidden');
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML = '';
        document.removeEventListener('keydown', onKey);
        if (previousFocused?.isConnected) {
            previousFocused.focus();
        }
    };

    const onKey = createDialogKeyHandler(root, close);

    root.onclick = (e) => {
        if (e.target === root) close();
    };
    document.addEventListener('keydown', onKey);

    root.querySelectorAll('[data-modal-close]').forEach((btn) => {
        btn.addEventListener('click', close);
    });

    if (onMount) onMount(root, close);
    if (!root.contains(document.activeElement)) {
        root.querySelector('[data-modal-close]')?.focus();
    }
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
                    <label class="field__label" for="tf-description">Details / Remarks (Optional)</label>
                    <textarea class="textarea" id="tf-description" name="description" rows="3" placeholder="Technical parameters, current status, or remarks...">${escapeHtml(task?.description || '')}</textarea>
                    ${
                        !isEdit
                            ? `<span class="field__hint">Saved as task details and creates the first timestamped entry in the update log.</span>`
                            : ''
                    }
                </div>

                ${
                    isCompleted
                        ? `<div class="field">
                            <span class="field__label">Sub-tasks (${task?.subtask_done_count || 0}/${task?.subtask_count || 0})</span>
                            <span class="field__hint">Reopen this task to modify its sub-tasks.</span>
                           </div>`
                        : `<div class="field">
                            <div class="field__label-row">
                                <span class="field__label">Sub-tasks (Optional)</span>
                                <div class="field__label-actions">
                                    <button type="button" class="btn btn--secondary btn--xs" id="tf-add-subtask-btn">${ICONS.plus}<span>Add Sub-task</span></button>
                                </div>
                            </div>
                            <div id="tf-subtasks-builder" class="subtask-builder"></div>
                            <span class="field__hint">Optional checklist items shown via a dropdown under this task on the board.</span>
                           </div>`
                }

                ${
                    isEdit
                        ? `<div class="alert alert--info">To add new progress updates without overwriting earlier notes, use <strong>+ Note</strong> or <strong>View Details</strong>.</div>`
                        : ''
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

            const subtaskDrafts = Array.isArray(task?.subtasks)
                ? task.subtasks.map((s) => ({
                      id: s.id,
                      title: s.title || '',
                      done: Boolean(s.done),
                      start_date: s.start_date || '',
                      due_date: s.due_date || '',
                      note: s.note || '',
                  }))
                : [];

            const builderEl = root.querySelector('#tf-subtasks-builder');
            const renderSubtaskBuilder = ({ focusIdx = null } = {}) => {
                if (!builderEl) return;
                if (subtaskDrafts.length === 0) {
                    builderEl.innerHTML = `<div class="subtask-builder__empty">No sub-tasks added. Click <strong>+ Add Sub-task</strong> if this task has smaller steps.</div>`;
                    return;
                }
                builderEl.innerHTML = subtaskDrafts
                    .map(
                        (s, idx) => `
                        <div class="subtask-builder__row" data-draft-idx="${idx}">
                            <div class="subtask-builder__top">
                                <input type="checkbox" class="subtask-check" data-draft-done="${idx}" ${s.done ? 'checked' : ''} aria-label="Sub-task ${idx + 1} completed">
                                <input type="text" class="input subtask-builder__title" data-draft-title="${idx}" maxlength="255" value="${escapeHtml(s.title)}" placeholder="Sub-task title..." aria-label="Sub-task ${idx + 1} title">
                                <button type="button" class="icon-btn icon-btn--danger" data-draft-remove="${idx}" title="Remove sub-task" aria-label="Remove sub-task ${idx + 1}">${ICONS.trash}</button>
                            </div>
                            <div class="subtask-builder__dates">
                                <label class="subtask-date-field">
                                    <span class="subtask-date-field__label">Start</span>
                                    <input type="date" class="input subtask-builder__date" data-draft-start="${idx}" value="${escapeHtml(s.start_date || '')}" aria-label="Sub-task ${idx + 1} start date" title="Defaults to today if left blank">
                                </label>
                                <label class="subtask-date-field">
                                    <span class="subtask-date-field__label">Due</span>
                                    <input type="date" class="input subtask-builder__date" data-draft-due="${idx}" value="${escapeHtml(s.due_date || '')}" aria-label="Sub-task ${idx + 1} due date">
                                </label>
                            </div>
                            <input type="text" class="input subtask-builder__note" data-draft-note="${idx}" maxlength="1000" value="${escapeHtml(s.note || '')}" placeholder="Optional short note..." aria-label="Sub-task ${idx + 1} note">
                        </div>
                    `
                    )
                    .join('');

                builderEl.querySelectorAll('[data-draft-done]').forEach((el) => {
                    el.addEventListener('change', () => {
                        const i = Number(el.getAttribute('data-draft-done'));
                        if (subtaskDrafts[i]) subtaskDrafts[i].done = el.checked;
                    });
                });
                builderEl.querySelectorAll('[data-draft-title]').forEach((el) => {
                    el.addEventListener('input', () => {
                        const i = Number(el.getAttribute('data-draft-title'));
                        if (subtaskDrafts[i]) subtaskDrafts[i].title = el.value;
                    });
                    el.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            root.querySelector('#tf-add-subtask-btn')?.click();
                        }
                    });
                });
                builderEl.querySelectorAll('[data-draft-start]').forEach((el) => {
                    el.addEventListener('change', () => {
                        const i = Number(el.getAttribute('data-draft-start'));
                        if (subtaskDrafts[i]) subtaskDrafts[i].start_date = el.value;
                    });
                });
                builderEl.querySelectorAll('[data-draft-due]').forEach((el) => {
                    el.addEventListener('change', () => {
                        const i = Number(el.getAttribute('data-draft-due'));
                        if (subtaskDrafts[i]) subtaskDrafts[i].due_date = el.value;
                    });
                });
                builderEl.querySelectorAll('[data-draft-note]').forEach((el) => {
                    el.addEventListener('input', () => {
                        const i = Number(el.getAttribute('data-draft-note'));
                        if (subtaskDrafts[i]) subtaskDrafts[i].note = el.value;
                    });
                });
                builderEl.querySelectorAll('[data-draft-remove]').forEach((el) => {
                    el.addEventListener('click', () => {
                        const i = Number(el.getAttribute('data-draft-remove'));
                        subtaskDrafts.splice(i, 1);
                        renderSubtaskBuilder();
                    });
                });

                if (focusIdx !== null) {
                    builderEl.querySelector(`[data-draft-title="${focusIdx}"]`)?.focus();
                }
            };

            renderSubtaskBuilder();

            root.querySelector('#tf-add-subtask-btn')?.addEventListener('click', () => {
                subtaskDrafts.push({ id: null, title: '', done: false, start_date: '', due_date: '', note: '' });
                renderSubtaskBuilder({ focusIdx: subtaskDrafts.length - 1 });
            });

            const form = root.querySelector('#task-modal-form');
            const errBox = root.querySelector('#task-form-error');
            const submitBtn = root.querySelector('#tf-submit-btn');

            form?.addEventListener('submit', async (e) => {
                e.preventDefault();
                errBox.classList.add('hidden');
                const fd = new FormData(form);
                const detailsValue = fd.get('description') || '';
                const payload = {
                    title: fd.get('title') || '',
                    priority: fd.get('priority') || 'Regular',
                    category_id: fd.get('category_id') || null,
                    start_date: fd.get('start_date') || '',
                    due_date: fd.get('due_date') || '',
                    description: detailsValue,
                };

                if (!isCompleted) {
                    payload.subtasks = subtaskDrafts;
                }

                if (!isCompleted && fd.has('status')) {
                    payload.status = fd.get('status');
                }
                if (!isEdit) {
                    payload.initial_note = detailsValue;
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

export function openQuickSubtaskModal({ task, onAdded }) {
    const html = `
        <div class="modal__header">
            <h2 class="modal__title">Add Sub-task</h2>
            <button type="button" class="icon-btn" data-modal-close aria-label="Close modal">${ICONS.close}</button>
        </div>
        <form id="quick-subtask-form">
            <div class="modal__body">
                <div>
                    <div style="font-weight:700;color:var(--ink-primary);margin-bottom:6px;overflow-wrap:anywhere;">${escapeHtml(task.title)}</div>
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                        ${priorityBadgeHtml(task.priority)}
                        ${statusBadgeHtml(task.status)}
                        ${
                            (task.subtask_count || 0) > 0
                                ? `<span class="count-pill">${task.subtask_done_count || 0}/${task.subtask_count} sub-tasks</span>`
                                : ''
                        }
                    </div>
                </div>
                <div id="qs-error" class="alert alert--danger hidden" role="alert"></div>
                <div class="field">
                    <label class="field__label" for="qs-title">Sub-task Title<span class="field__required">*</span></label>
                    <input class="input" id="qs-title" name="title" type="text" maxlength="255" placeholder="e.g. Finalize fixture drawing..." required>
                </div>
                <div class="field field--row">
                    <div class="field">
                        <label class="field__label" for="qs-start">Start Date (Optional)</label>
                        <input class="input" id="qs-start" name="start_date" type="date" title="Defaults to today if left blank">
                    </div>
                    <div class="field">
                        <label class="field__label" for="qs-due">Due Date (Optional)</label>
                        <input class="input" id="qs-due" name="due_date" type="date">
                    </div>
                </div>
                <div class="field">
                    <label class="field__label" for="qs-note">Short Note (Optional)</label>
                    <input class="input" id="qs-note" name="note" type="text" maxlength="1000" placeholder="Optional details or remarks...">
                </div>
            </div>
            <div class="modal__footer">
                <button type="button" class="btn btn--secondary" data-modal-close>Cancel</button>
                <button type="submit" id="qs-submit-btn" class="btn btn--primary">${ICONS.plus}<span>Add Sub-task</span></button>
            </div>
        </form>
    `;

    openModalShell(html, {
        small: true,
        onMount: (root, close) => {
            const titleEl = root.querySelector('#qs-title');
            titleEl?.focus();
            const startEl = root.querySelector('#qs-start');
            const dueEl = root.querySelector('#qs-due');
            const noteEl = root.querySelector('#qs-note');
            const errBox = root.querySelector('#qs-error');
            const submitBtn = root.querySelector('#qs-submit-btn');

            root.querySelector('#quick-subtask-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                errBox.classList.add('hidden');
                const title = titleEl.value.trim();
                if (!title) {
                    errBox.textContent = 'Please enter a sub-task title.';
                    errBox.classList.remove('hidden');
                    titleEl.focus();
                    return;
                }

                submitBtn.disabled = true;
                submitBtn.textContent = 'Adding...';

                try {
                    const res = await apiRequest('api/subtasks.php', {
                        method: 'POST',
                        body: {
                            task_id: task.id,
                            title,
                            start_date: startEl?.value || '',
                            due_date: dueEl?.value || '',
                            note: noteEl?.value || '',
                        },
                    });
                    close();
                    showToast('Sub-task added.', 'success');
                    if (onAdded) onAdded(res.subtask);
                } catch (err) {
                    errBox.textContent = err.message;
                    errBox.classList.remove('hidden');
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = `${ICONS.plus}<span>Add Sub-task</span>`;
                }
            });
        },
    });
}

export function openCompleteConfirmModal({ task, currentMonthLabel, onConfirmed }) {
    const totalSubs = Number(task.subtask_count ?? (task.subtasks?.length || 0));
    const doneSubs = Number(task.subtask_done_count ?? 0);
    const pendingSubs = Math.max(0, totalSubs - doneSubs);

    const html = `
        <div class="modal__header">
            <h2 class="modal__title">Mark Task as Completed</h2>
            <button type="button" class="icon-btn" data-modal-close aria-label="Close dialog">${ICONS.close}</button>
        </div>
        <div class="modal__body">
            <p style="margin:0;color:var(--ink-secondary);">
                Mark <strong>${escapeHtml(task.title)}</strong> as completed?
            </p>
            ${
                pendingSubs > 0
                    ? `<div class="alert alert--warning">
                        <strong>Pending sub-tasks:</strong> ${pendingSubs} of ${totalSubs} sub-task${totalSubs === 1 ? '' : 's'} ${pendingSubs === 1 ? 'is' : 'are'} still unchecked. You can still mark this task as done, and all sub-tasks will stay preserved.
                       </div>`
                    : ''
            }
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

    const previousFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const close = () => {
        root.classList.add('hidden');
        root.setAttribute('aria-hidden', 'true');
        root.innerHTML = '';
        document.removeEventListener('keydown', onKey);
        if (previousFocused?.isConnected) {
            previousFocused.focus();
        }
    };

    const onKey = createDialogKeyHandler(root, close);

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
    root.querySelector('[data-drawer-close]')?.focus();
    document.addEventListener('keydown', onKey);

    let activeTab = 'notes';
    const drawerEditingSubtasks = new Map();
    const drawerUpdatingSubtasks = new Map();
    let lastData = null;

    const renderDrawerData = (data) => {
        lastData = data;
        const t = data.task;
        const notes = data.notes || [];
        const activities = data.activities || [];
        const isCompleted = t.status === 'Completed';

        const dotClass = (evType) => {
            if (evType === 'completed' || evType === 'subtask_completed') return 'activity-entry__dot--completed';
            if (evType === 'reopened' || evType === 'subtask_reopened') return 'activity-entry__dot--reopened';
            if (evType === 'note_added' || evType.startsWith('subtask_')) return 'activity-entry__dot--note';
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
                        ${a.new_value && (a.event_type === 'note_added' || a.event_type === 'subtask_added' || a.event_type === 'subtask_updated') ? `<div class="activity-entry__detail">"${escapeHtml(a.new_value)}"</div>` : ''}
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
                                <div class="detail-meta-item__label" style="margin-bottom:5px;">Details / Remarks</div>
                                <div class="note-entry__text" style="color:var(--ink-secondary);">${escapeHtml(t.description)}</div>
                               </div>`
                            : ''
                    }

                    ${subtaskPanelHtml(t, {
                        tz: timezone,
                        readOnly: isCompleted,
                        editingSubtaskId: drawerEditingSubtasks.get(String(t.id)) || null,
                        updatingSubtaskId: drawerUpdatingSubtasks.get(String(t.id)) || null,
                        showHeader: true,
                        showQuickAdd: false,
                    })}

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

        wireSubtaskPanelEvents(root, {
            editingSubtaskByTask: drawerEditingSubtasks,
            updatingSubtaskByTask: drawerUpdatingSubtasks,
            onMutated: async () => {
                await loadAndRender();
                if (onChanged) onChanged();
            },
            onUiUpdate: () => {
                if (lastData) renderDrawerData(lastData);
            },
        });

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
    };

    const loadAndRender = async () => {
        try {
            const data = await apiRequest(`api/tasks.php?id=${encodeURIComponent(taskId)}`);
            renderDrawerData(data);
        } catch (err) {
            close();
            showToast(err.message, 'error');
        }
    };

    await loadAndRender();
}
