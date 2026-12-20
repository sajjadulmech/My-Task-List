/**
 * Shared DOM, XSS-escaping, SVG icon, badge, date, and toast utilities.
 */

export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function debounce(fn, delayMs = 220) {
    let timer = null;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delayMs);
    };
}

const ymdFormatterCache = new Map();

export function todayYmd(timeZone = 'Asia/Dhaka') {
    try {
        let fmt = ymdFormatterCache.get(timeZone);
        if (!fmt) {
            fmt = new Intl.DateTimeFormat('en-CA', {
                timeZone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            });
            ymdFormatterCache.set(timeZone, fmt);
        }
        const parts = fmt.formatToParts(new Date());
        const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
        return `${map.year}-${map.month}-${map.day}`;
    } catch {
        return new Date().toISOString().slice(0, 10);
    }
}

export function isDueOverdue(dueYmd, status, timeZone = 'Asia/Dhaka') {
    if (!dueYmd || status === 'Completed') return false;
    return dueYmd < todayYmd(timeZone);
}

export const ICONS = {
    plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
    checkCircle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
    eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
    eyeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
    edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
    note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
    moreVertical: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="12" cy="19" r="1.75"/></svg>`,
    rotateCcw: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`,
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    filter: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
    arrowUpDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/></svg>`,
    chevronDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`,
    listChecks: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/></svg>`,
    inbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>`,
};

export const PRIORITY_LEVELS = ['Highest', 'High', 'Regular', 'Low'];

export const PRIORITY_META = {
    Highest: {
        label: 'Highest',
        rank: 1,
        badgeClass: 'badge--highest',
        selectClass: 'inline-pill-select--highest',
        rowClass: 'priority-row--highest',
        dotColor: 'var(--danger-solid)',
        progressClass: 'progress-fill--danger',
    },
    High: {
        label: 'High',
        rank: 2,
        badgeClass: 'badge--high',
        selectClass: 'inline-pill-select--high',
        rowClass: 'priority-row--high',
        dotColor: 'var(--amber-dot)',
        progressClass: 'progress-fill--amber',
    },
    Regular: {
        label: 'Regular',
        rank: 3,
        badgeClass: 'badge--regular',
        selectClass: 'inline-pill-select--regular',
        rowClass: 'priority-row--regular',
        dotColor: 'var(--blue-dot)',
        progressClass: 'progress-fill--blue',
    },
    Low: {
        label: 'Low',
        rank: 4,
        badgeClass: 'badge--low',
        selectClass: 'inline-pill-select--low',
        rowClass: 'priority-row--low',
        dotColor: 'var(--ink-muted)',
        progressClass: 'progress-fill--grey',
    },
};

export function normalizePriorityValue(value) {
    const v = String(value ?? '').trim().toLowerCase();
    if (v === 'highest' || v === 'urgent' || v === 'critical' || v === 'p0' || v === '0') return 'Highest';
    if (v === 'high' || v === 'p1' || v === '1') return 'High';
    if (v === 'regular' || v === 'normal' || v === 'medium' || v === 'p2' || v === '2') return 'Regular';
    if (v === 'low' || v === 'p3' || v === '3') return 'Low';
    return null;
}

export function priorityBadgeHtml(priority) {
    const p = normalizePriorityValue(priority) || 'Regular';
    const meta = PRIORITY_META[p];
    return `<span class="badge ${meta.badgeClass}" title="${escapeHtml(p)} Priority"><span class="badge__dot" aria-hidden="true"></span>${escapeHtml(p)}</span>`;
}

export function statusBadgeHtml(status) {
    let cls = 'badge--not-started';
    if (status === 'In Progress') cls = 'badge--in-progress';
    else if (status === 'On Hold') cls = 'badge--on-hold';
    else if (status === 'Completed') cls = 'badge--completed';
    return `<span class="badge ${cls}">${escapeHtml(status)}</span>`;
}

export function statusSelectClass(status) {
    if (status === 'In Progress') return 'inline-pill-select--in-progress';
    if (status === 'On Hold') return 'inline-pill-select--on-hold';
    return 'inline-pill-select--not-started';
}

export function prioritySelectClass(priority) {
    const p = normalizePriorityValue(priority) || 'Regular';
    return PRIORITY_META[p].selectClass;
}

export function priorityRowClass(priority) {
    const p = normalizePriorityValue(priority) || 'Regular';
    return PRIORITY_META[p].rowClass;
}

export function subtaskToggleBtnHtml(task, isExpanded = false, { allowEmpty = true } = {}) {
    const total = Number(task.subtask_count ?? (task.subtasks?.length || 0));
    const done = Number(task.subtask_done_count ?? 0);
    if (!allowEmpty && total === 0) return '';

    const allDone = total > 0 && done === total;
    const label = total > 0 ? `Sub-tasks ${done}/${total}` : 'Sub-tasks';
    const cls = [
        'subtask-toggle-btn',
        total > 0 ? 'has-subtasks' : 'is-empty',
        allDone ? 'is-all-done' : '',
        isExpanded ? 'is-expanded' : '',
    ]
        .filter(Boolean)
        .join(' ');

    return `
        <button type="button" class="${cls}" data-subtask-toggle="${task.id}" aria-expanded="${isExpanded ? 'true' : 'false'}" title="${isExpanded ? 'Hide sub-tasks' : 'Show sub-tasks'}">
            ${ICONS.listChecks}
            <span>${escapeHtml(label)}</span>
            <span class="subtask-toggle-btn__chevron">${ICONS.chevronDown}</span>
        </button>
    `;
}

export function subtaskPanelHtml(
    task,
    {
        tz = 'Asia/Dhaka',
        readOnly = false,
        editingSubtaskId = null,
        updatingSubtaskId = null,
        showHeader = false,
        showQuickAdd = false,
    } = {}
) {
    const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
    const total = subtasks.length;
    const doneCount = subtasks.reduce((acc, s) => acc + (s.done ? 1 : 0), 0);

    const itemsHtml =
        total === 0
            ? `<div class="subtask-empty">${readOnly ? 'No sub-tasks recorded.' : showQuickAdd ? 'No sub-tasks yet. Add one below.' : 'No sub-tasks yet.'}</div>`
            : `<ul class="subtask-list">
                ${subtasks
                    .map((s) => {
                        if (!readOnly && Number(editingSubtaskId) === Number(s.id)) {
                            return `
                                <li class="subtask-item subtask-item--editing" data-subtask-id="${s.id}">
                                    <form class="subtask-edit-form" data-subtask-edit-form="${s.id}">
                                        <div class="subtask-edit-form__row">
                                            <input type="text" class="input" name="title" maxlength="255" value="${escapeHtml(s.title)}" placeholder="Sub-task title..." aria-label="Sub-task title" required>
                                        </div>
                                        <div class="subtask-edit-form__dates">
                                            <label class="subtask-date-field">
                                                <span class="subtask-date-field__label">Start</span>
                                                <input type="date" class="input subtask-edit-form__date" name="start_date" value="${escapeHtml(s.start_date || '')}" aria-label="Sub-task start date">
                                            </label>
                                            <label class="subtask-date-field">
                                                <span class="subtask-date-field__label">Due</span>
                                                <input type="date" class="input subtask-edit-form__date" name="due_date" value="${escapeHtml(s.due_date || '')}" aria-label="Sub-task due date">
                                            </label>
                                        </div>
                                        <div class="subtask-edit-form__row">
                                            <input type="text" class="input" name="note" maxlength="1000" value="${escapeHtml(s.note || '')}" placeholder="Current update / note..." aria-label="Sub-task note (optional)">
                                            <div class="subtask-edit-form__actions">
                                                <button type="button" class="btn btn--secondary btn--xs" data-subtask-cancel-edit="${s.id}">Cancel</button>
                                                <button type="submit" class="btn btn--primary btn--xs">Save</button>
                                            </div>
                                        </div>
                                    </form>
                                </li>
                            `;
                        }

                        const isUpdating = !readOnly && Number(updatingSubtaskId) === Number(s.id);
                        const overdue = !readOnly && isDueOverdue(s.due_date, s.done ? 'Completed' : 'In Progress', tz);
                        return `
                            <li class="subtask-item ${s.done ? 'is-done' : ''} ${isUpdating ? 'subtask-item--updating' : ''}" data-subtask-id="${s.id}">
                                <div class="subtask-item__row">
                                    <label class="subtask-item__check-wrap">
                                        <input type="checkbox" class="subtask-check" data-subtask-check="${s.id}" data-task-id="${task.id}" ${s.done ? 'checked' : ''} ${readOnly ? 'disabled' : ''} aria-label="Mark '${escapeHtml(s.title)}' ${s.done ? 'pending' : 'done'}">
                                        <span class="subtask-item__body">
                                            <span class="subtask-item__title">${escapeHtml(s.title)}</span>
                                            ${
                                                s.start_date_formatted || s.due_date_formatted
                                                    ? `<span class="subtask-item__meta">
                                                        ${s.start_date_formatted ? `<span class="due-pill">Start ${escapeHtml(s.start_date_formatted)}</span>` : ''}
                                                        ${s.due_date_formatted ? `<span class="due-pill ${overdue ? 'due-pill--overdue' : ''}">Due ${escapeHtml(s.due_date_formatted)}</span>` : ''}
                                                       </span>`
                                                    : ''
                                            }
                                            ${
                                                s.note && !isUpdating
                                                    ? `<span class="subtask-item__note-box">
                                                        <span class="subtask-item__note-label">Update:</span>
                                                        <span class="subtask-item__note">${escapeHtml(s.note)}</span>
                                                        ${s.updated_at_formatted ? `<span class="subtask-item__note-time">${escapeHtml(s.updated_at_formatted)}</span>` : ''}
                                                       </span>`
                                                    : ''
                                            }
                                        </span>
                                    </label>
                                    ${
                                        !readOnly
                                            ? `<div class="subtask-item__actions">
                                                <button type="button" class="icon-btn ${s.note ? 'is-has-note' : ''} ${isUpdating ? 'is-active' : ''}" data-subtask-update="${s.id}" data-task-id="${task.id}" title="${s.note ? 'Edit progress update' : 'Add progress update'}" aria-label="Update progress for ${escapeHtml(s.title)}" aria-expanded="${isUpdating}">${ICONS.note}</button>
                                                <button type="button" class="icon-btn" data-subtask-edit="${s.id}" data-task-id="${task.id}" title="Edit sub-task" aria-label="Edit sub-task ${escapeHtml(s.title)}">${ICONS.edit}</button>
                                                <button type="button" class="icon-btn icon-btn--danger" data-subtask-delete="${s.id}" data-task-id="${task.id}" title="Delete sub-task" aria-label="Delete sub-task ${escapeHtml(s.title)}">${ICONS.trash}</button>
                                               </div>`
                                            : ''
                                    }
                                </div>
                                ${
                                    isUpdating
                                        ? `<form class="subtask-update-form" data-subtask-update-form="${s.id}">
                                            <textarea class="textarea subtask-update-form__input" name="note" rows="2" maxlength="1000" placeholder="Write what you are doing on this sub-task..." aria-label="Progress update for ${escapeHtml(s.title)}">${escapeHtml(s.note || '')}</textarea>
                                            <div class="subtask-update-form__actions">
                                                <button type="button" class="btn btn--secondary btn--xs" data-subtask-cancel-update="${s.id}">Cancel</button>
                                                <button type="submit" class="btn btn--primary btn--xs">Save Update</button>
                                            </div>
                                           </form>`
                                        : ''
                                }
                            </li>
                        `;
                    })
                    .join('')}
               </ul>`;

    const quickAddHtml =
        readOnly || !showQuickAdd
            ? ''
            : `
            <form class="subtask-quick-add" data-subtask-add-form="${task.id}">
                <div class="subtask-quick-add__main">
                    <input type="text" class="input subtask-quick-add__title" name="title" maxlength="255" placeholder="Add a sub-task under this task..." aria-label="New sub-task title" required>
                    <button type="button" class="btn btn--ghost btn--xs" data-subtask-opts-toggle aria-expanded="false" title="Add optional start date, due date, or note">+ Details</button>
                    <button type="submit" class="btn btn--primary btn--xs">${ICONS.plus}<span>Add</span></button>
                </div>
                <div class="subtask-quick-add__extras hidden">
                    <label class="subtask-date-field">
                        <span class="subtask-date-field__label">Start</span>
                        <input type="date" class="input" name="start_date" aria-label="Sub-task start date (optional)" title="Defaults to today if left blank">
                    </label>
                    <label class="subtask-date-field">
                        <span class="subtask-date-field__label">Due</span>
                        <input type="date" class="input" name="due_date" aria-label="Sub-task due date (optional)">
                    </label>
                    <input type="text" class="input subtask-quick-add__note" name="note" maxlength="1000" placeholder="Optional short note..." aria-label="Sub-task note (optional)">
                </div>
            </form>
        `;

    return `
        <div class="subtask-panel" data-subtask-panel="${task.id}">
            ${
                showHeader
                    ? `<div class="subtask-panel__header">
                        <span class="subtask-panel__title">${ICONS.listChecks}<span>Sub-tasks</span></span>
                        <span class="count-pill ${total > 0 && doneCount === total ? 'count-pill--done' : ''}">${doneCount}/${total} done</span>
                       </div>`
                    : ''
            }
            ${itemsHtml}
            ${quickAddHtml}
        </div>
    `;
}

export function showToast(message, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type === 'success' ? 'toast--success' : type === 'error' ? 'toast--error' : ''}`;
    toast.setAttribute('role', 'status');

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.style.color = '#ffffff';
    closeBtn.style.width = '24px';
    closeBtn.style.height = '24px';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.innerHTML = ICONS.close;
    closeBtn.addEventListener('click', () => toast.remove());

    toast.append(msgSpan, closeBtn);
    region.appendChild(toast);

    setTimeout(() => {
        if (toast.isConnected) toast.remove();
    }, 4000);
}
