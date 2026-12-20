/**
 * Page View Renderers:
 * - Dashboard (KPI Summary Cards + Active Task Board)
 * - Active Tasks Workspace
 * - Completed History / Dynamic Monthly Archive
 * - Reports & Statistics
 * - Settings (CSV Migration, Export, Workspace, Categories, Password)
 */

import { apiRequest, downloadCsvExport, downloadJsonBackup, importWorkspaceBackupJson } from './api.js';
import { renderBreakdownBars, renderMonthlyTrendChart } from './charts.js';
import {
    openCompleteConfirmModal,
    openDeleteConfirmModal,
    openQuickNoteModal,
    openQuickSubtaskModal,
    openReopenConfirmModal,
    openTaskDetailDrawer,
    openTaskFormModal,
    wireSubtaskPanelEvents,
} from './modals.js';
import {
    debounce,
    escapeHtml,
    ICONS,
    isDueOverdue,
    normalizePriorityValue,
    priorityBadgeHtml,
    PRIORITY_LEVELS,
    PRIORITY_META,
    priorityRowClass,
    prioritySelectClass,
    showToast,
    statusBadgeHtml,
    statusSelectClass,
    subtaskPanelHtml,
    subtaskToggleBtnHtml,
} from './utils.js';

const expandedSubtaskTaskIds = new Set();
const editingSubtaskByTask = new Map();
const updatingSubtaskByTask = new Map();

const CHEVRON_SVG = `<svg class="pill-select-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;

function renderNotePreviewHtml(t, { emptyLabel = 'No updates yet' } = {}) {
    const noteText = t.latest_note || t.description || '';

    return `
        <div class="note-preview">
            ${
                noteText
                    ? `<div class="note-preview__text">${escapeHtml(noteText)}</div>`
                    : `<div class="note-preview__empty">${escapeHtml(emptyLabel)}</div>`
            }
        </div>
    `;
}

function renderCardNoteHtml(t) {
    const noteText = t.latest_note || t.description || '';
    if (!noteText) return '';

    return `
        <div class="task-card__note">
            <div>${escapeHtml(noteText)}</div>
        </div>
    `;
}

let activeRowMenuCleanup = null;

function closeActiveRowMenu({ restoreFocus = false } = {}) {
    if (activeRowMenuCleanup) {
        activeRowMenuCleanup(restoreFocus);
        activeRowMenuCleanup = null;
    }
}

/**
 * Opens a fixed-position action menu for an active task row (Add Sub-task / Mark as Done / Delete),
 * anchored to the trigger button so it is never clipped by table scroll containers.
 */
function toggleRowActionMenu(triggerBtn, { onAddSubtask, onDone, onDelete }) {
    const isSameTrigger = triggerBtn.getAttribute('aria-expanded') === 'true';
    closeActiveRowMenu();
    if (isSameTrigger) return;

    const menu = document.createElement('div');
    menu.className = 'row-action-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Task actions');
    menu.innerHTML = `
        <button type="button" class="row-action-menu__item row-action-menu__item--subtask" role="menuitem" data-menu-choice="subtask">
            ${ICONS.plus}
            <span>Add Sub-task</span>
        </button>
        <button type="button" class="row-action-menu__item row-action-menu__item--done" role="menuitem" data-menu-choice="done">
            ${ICONS.check}
            <span>Mark as Done</span>
        </button>
        <button type="button" class="row-action-menu__item row-action-menu__item--danger" role="menuitem" data-menu-choice="delete">
            ${ICONS.trash}
            <span>Delete</span>
        </button>
    `;

    menu.style.visibility = 'hidden';
    document.body.appendChild(menu);

    const rect = triggerBtn.getBoundingClientRect();
    const menuWidth = menu.offsetWidth;
    const menuHeight = menu.offsetHeight;
    const gap = 6;
    const margin = 8;

    const left = Math.min(
        Math.max(margin, rect.right - menuWidth),
        window.innerWidth - menuWidth - margin
    );
    const openAbove = rect.bottom + gap + menuHeight > window.innerHeight - margin;
    const top = openAbove
        ? Math.max(margin, rect.top - menuHeight - gap)
        : rect.bottom + gap;

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = '';
    triggerBtn.setAttribute('aria-expanded', 'true');

    const cleanup = (restoreFocus = false) => {
        menu.remove();
        triggerBtn.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', onOutsidePointerDown, true);
        document.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('resize', onViewportChange);
        window.removeEventListener('hashchange', onViewportChange);
        document.removeEventListener('scroll', onViewportChange, true);
        if (restoreFocus && triggerBtn.isConnected) {
            triggerBtn.focus();
        }
    };

    const onOutsidePointerDown = (e) => {
        if (!menu.contains(e.target) && !triggerBtn.contains(e.target)) {
            closeActiveRowMenu();
        }
    };

    const onViewportChange = () => closeActiveRowMenu();

    const onKeyDown = (e) => {
        const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
        const idx = items.indexOf(document.activeElement);
        if (e.key === 'Escape') {
            e.preventDefault();
            closeActiveRowMenu({ restoreFocus: true });
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            items[(idx + 1) % items.length]?.focus();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            items[(idx - 1 + items.length) % items.length]?.focus();
        } else if (e.key === 'Tab') {
            closeActiveRowMenu();
        }
    };

    menu.querySelector('[data-menu-choice="subtask"]')?.addEventListener('click', () => {
        closeActiveRowMenu();
        onAddSubtask();
    });
    menu.querySelector('[data-menu-choice="done"]')?.addEventListener('click', () => {
        closeActiveRowMenu();
        onDone();
    });
    menu.querySelector('[data-menu-choice="delete"]')?.addEventListener('click', () => {
        closeActiveRowMenu();
        onDelete();
    });

    activeRowMenuCleanup = cleanup;
    document.addEventListener('pointerdown', onOutsidePointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('hashchange', onViewportChange);
    document.addEventListener('scroll', onViewportChange, true);
    menu.querySelector('[role="menuitem"]')?.focus();
}

function inlinePriorityControlHtml(t) {
    const current = normalizePriorityValue(t.priority) || 'Regular';
    return `
        <span class="pill-select-wrap ${prioritySelectClass(current)}">
            <span class="pill-select-label" aria-hidden="true">
                <span class="badge__dot"></span>
                <span>${escapeHtml(current)}</span>
                ${CHEVRON_SVG}
            </span>
            <select class="pill-select-native" data-inline-priority="${t.id}" aria-label="Priority for ${escapeHtml(t.title)}">
                ${PRIORITY_LEVELS.map(
                    (level) => `<option value="${level}" ${current === level ? 'selected' : ''}>${level}</option>`
                ).join('')}
            </select>
        </span>
    `;
}

function inlineStatusControlHtml(t) {
    return `
        <span class="pill-select-wrap ${statusSelectClass(t.status)}">
            <span class="pill-select-label" aria-hidden="true">
                <span>${escapeHtml(t.status)}</span>
                ${CHEVRON_SVG}
            </span>
            <select class="pill-select-native" data-inline-status="${t.id}" aria-label="Status for ${escapeHtml(t.title)}">
                <option value="Not Started" ${t.status === 'Not Started' ? 'selected' : ''}>Not Started</option>
                <option value="In Progress" ${t.status === 'In Progress' ? 'selected' : ''}>In Progress</option>
                <option value="On Hold" ${t.status === 'On Hold' ? 'selected' : ''}>On Hold</option>
            </select>
        </span>
    `;
}

/**
 * Shared Active Task Board renderer (used by Dashboard, Active Tasks, and On Hold Tasks pages).
 */
function mountActiveTaskBoard(
    container,
    state,
    {
        title = 'Active Tasks',
        showQuickPills = false,
        filterState = state.activeFilters,
        fixedStatus = '',
        excludeOnHold = false,
        defaultCreateStatus = 'Not Started',
        emptyTitle = 'No active tasks right now',
        emptyFilteredTitle = 'No matching active tasks',
        emptyDesc = 'Add a new engineering or process task, or import your existing Google Sheet CSV in Settings.',
        onRefreshAll,
    }
) {
    const f = filterState;
    if (excludeOnHold && f.status === 'On Hold') {
        f.status = '';
    }
    const catOptions = [
        `<option value="">All Categories</option>`,
        ...state.categories.map(
            (c) => `<option value="${c.id}" ${String(f.category) === String(c.id) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
        ),
        `<option value="uncategorized" ${f.category === 'uncategorized' ? 'selected' : ''}>Uncategorized</option>`,
    ].join('');

    const hasActiveFilter = Boolean(f.search || f.priority || (!fixedStatus && f.status) || f.category);

    container.innerHTML = `
        <section class="board-panel" aria-label="${escapeHtml(title)}">
            <div class="board-toolbar board-toolbar--inline">
                <div class="board-toolbar__top">
                    <div class="board-toolbar__title-wrap">
                        <h2 class="board-toolbar__title">${escapeHtml(title)}</h2>
                        <span id="active-board-count" class="count-pill">0</span>
                    </div>
                    <button type="button" id="mobile-filter-btn" class="btn btn--secondary btn--sm mobile-filter-toggle" aria-expanded="false">
                        ${ICONS.filter}
                        <span>Filters</span>
                    </button>
                </div>

                <div id="active-filters-bar" class="filters-bar filters-bar--inline is-collapsed-mobile">
                    <div class="search-box">
                        ${ICONS.search}
                        <input id="active-search-input" class="input" type="search" placeholder="Search task name or notes..." value="${escapeHtml(f.search)}" aria-label="Search active tasks">
                    </div>

                    <select id="active-priority-filter" class="select" aria-label="Filter by priority">
                        <option value="">All Priorities</option>
                        ${PRIORITY_LEVELS.map(
                            (level) => `<option value="${level}" ${f.priority === level ? 'selected' : ''}>${level}</option>`
                        ).join('')}
                    </select>

                    ${
                        fixedStatus
                            ? ''
                            : `<select id="active-status-filter" class="select" aria-label="Filter by status">
                                <option value="">All Statuses</option>
                                <option value="Not Started" ${f.status === 'Not Started' ? 'selected' : ''}>Not Started</option>
                                <option value="In Progress" ${f.status === 'In Progress' ? 'selected' : ''}>In Progress</option>
                                ${excludeOnHold ? '' : `<option value="On Hold" ${f.status === 'On Hold' ? 'selected' : ''}>On Hold</option>`}
                               </select>`
                    }

                    <select id="active-category-filter" class="select" aria-label="Filter by category">
                        ${catOptions}
                    </select>

                    <div class="sort-group">
                        <select id="active-sort-select" class="select" aria-label="Sort tasks by">
                            <option value="priority" ${f.sort === 'priority' ? 'selected' : ''}>Sort: Status &amp; Priority</option>
                            <option value="start_date" ${f.sort === 'start_date' ? 'selected' : ''}>Sort: Start Date</option>
                            <option value="updated_at" ${f.sort === 'updated_at' ? 'selected' : ''}>Sort: Recently Updated</option>
                            <option value="title" ${f.sort === 'title' ? 'selected' : ''}>Sort: Alphabetical</option>
                        </select>
                        <button type="button" id="active-sort-dir" class="icon-btn sort-dir-btn" title="Toggle sort direction" aria-label="Toggle sort direction">
                            ${ICONS.arrowUpDown}
                        </button>
                    </div>

                    <button type="button" id="clear-active-filters" class="btn btn--ghost btn--sm clear-filters-btn ${hasActiveFilter ? '' : 'hidden'}">
                        Clear
                    </button>
                </div>

                ${
                    showQuickPills
                        ? `<div class="quick-filter-pills" id="quick-filter-pills">
                            <button type="button" class="btn btn--xs ${!f.priority && !f.status ? 'btn--primary' : 'btn--secondary'}" data-qfilter="all">All Active</button>
                            <button type="button" class="btn btn--xs ${f.priority === 'Highest' && !f.status ? 'btn--primary' : 'btn--secondary'}" data-qfilter="highest">Highest</button>
                            <button type="button" class="btn btn--xs ${f.priority === 'High' && !f.status ? 'btn--primary' : 'btn--secondary'}" data-qfilter="high">High</button>
                            <button type="button" class="btn btn--xs ${f.status === 'In Progress' ? 'btn--primary' : 'btn--secondary'}" data-qfilter="in_progress">In Progress</button>
                            <button type="button" class="btn btn--xs ${f.status === 'Not Started' ? 'btn--primary' : 'btn--secondary'}" data-qfilter="not_started">Not Started</button>
                            ${excludeOnHold ? '' : `<button type="button" class="btn btn--xs ${f.status === 'On Hold' ? 'btn--primary' : 'btn--secondary'}" data-qfilter="on_hold">On Hold</button>`}
                           </div>`
                        : ''
                }
            </div>

            <div id="active-board-results">
                <div class="empty-state"><p class="empty-state__desc">Loading active tasks...</p></div>
            </div>
        </section>
    `;

    const resultsEl = container.querySelector('#active-board-results');
    const countPill = container.querySelector('#active-board-count');
    const clearBtn = container.querySelector('#clear-active-filters');
    const filtersBar = container.querySelector('#active-filters-bar');
    const mobileFilterBtn = container.querySelector('#mobile-filter-btn');

    mobileFilterBtn?.addEventListener('click', () => {
        const collapsed = filtersBar.classList.toggle('is-collapsed-mobile');
        mobileFilterBtn.setAttribute('aria-expanded', String(!collapsed));
    });

    const syncClearBtn = () => {
        const active = Boolean(f.search || f.priority || (!fixedStatus && f.status) || f.category);
        clearBtn?.classList.toggle('hidden', !active);
    };

    const renderRows = (tasks) => {
        closeActiveRowMenu();
        if (countPill) countPill.textContent = `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`;

        if (tasks.length === 0) {
            const hasFilter = Boolean(f.search || f.priority || (!fixedStatus && f.status) || f.category);
            resultsEl.innerHTML = `
                <div class="empty-state">
                    <div class="empty-state__icon">${ICONS.inbox}</div>
                    <h3 class="empty-state__title">${escapeHtml(hasFilter ? emptyFilteredTitle : emptyTitle)}</h3>
                    <p class="empty-state__desc">${
                        escapeHtml(
                            hasFilter
                                ? 'Try adjusting or clearing your search and filter criteria.'
                                : emptyDesc
                        )
                    }</p>
                    ${
                        hasFilter
                            ? `<button type="button" class="btn btn--secondary btn--sm" id="empty-clear-btn">Clear Filters</button>`
                            : `<button type="button" class="btn btn--primary btn--sm" id="empty-add-btn">${ICONS.plus}<span>Add New Task</span></button>`
                    }
                </div>
            `;
            resultsEl.querySelector('#empty-clear-btn')?.addEventListener('click', () => {
                f.search = '';
                f.priority = '';
                if (!fixedStatus) f.status = '';
                f.category = '';
                syncFilterInputs();
                loadTasks();
            });
            resultsEl.querySelector('#empty-add-btn')?.addEventListener('click', () => {
                openTaskFormModal({
                    categories: state.categories,
                    timezone: state.settings.app_timezone,
                    defaultStatus: defaultCreateStatus,
                    onSaved: onRefreshAll,
                });
            });
            return;
        }

        const tz = state.settings?.app_timezone || 'Asia/Dhaka';
        const rowSubtaskArrowHtml = (t, isExpanded) => {
            const total = Number(t.subtask_count || 0);
            if (total === 0) {
                return `<span class="row-action-spacer" aria-hidden="true"></span>`;
            }
            const done = Number(t.subtask_done_count || 0);
            const allDone = done === total;
            return `<button type="button" class="icon-btn row-subtask-toggle ${allDone ? 'is-all-done' : ''}" data-subtask-toggle="${t.id}" aria-expanded="${isExpanded ? 'true' : 'false'}" title="${isExpanded ? 'Hide sub-tasks' : `Show sub-tasks (${done}/${total})`}" aria-label="${isExpanded ? 'Hide' : 'Show'} sub-tasks for ${escapeHtml(t.title)} (${done} of ${total} done)">${ICONS.chevronDown}</button>`;
        };

        const desktopRows = tasks
            .map((t) => {
                const overdue = isDueOverdue(t.due_date, t.status, tz);
                const isExpanded = (t.subtask_count || 0) > 0 && expandedSubtaskTaskIds.has(t.id);
                if ((t.subtask_count || 0) === 0) expandedSubtaskTaskIds.delete(t.id);
                const editingSubId = editingSubtaskByTask.get(String(t.id)) || null;
                const updatingSubId = updatingSubtaskByTask.get(String(t.id)) || null;
                return `
                <tr class="${priorityRowClass(t.priority)} ${isExpanded ? 'is-subtask-open' : ''}" data-task-id="${t.id}">
                    <td class="col-task-name">
                        <button type="button" class="task-title-btn" data-action="view" data-id="${t.id}">${escapeHtml(t.title)}</button>
                        ${
                            t.category_name || t.due_date_formatted
                                ? `<div class="task-submeta">
                                    ${t.category_name ? `<span class="category-tag">${escapeHtml(t.category_name)}</span>` : ''}
                                    ${t.due_date_formatted ? `<span class="due-pill ${overdue ? 'due-pill--overdue' : ''}">Due ${escapeHtml(t.due_date_formatted)}</span>` : ''}
                                   </div>`
                                : ''
                        }
                    </td>
                    <td class="col-priority">${inlinePriorityControlHtml(t)}</td>
                    <td class="col-status">${inlineStatusControlHtml(t)}</td>
                    <td class="col-date">
                        ${
                            t.start_date_formatted
                                ? `<span class="date-text">${escapeHtml(t.start_date_formatted)}</span>`
                                : `<span class="date-text date-text--empty">Not set</span>`
                        }
                    </td>
                    <td class="col-notes">
                        ${renderNotePreviewHtml(t, { emptyLabel: 'No updates yet', showTimestamp: true })}
                    </td>
                    <td class="col-actions">
                        <div class="row-actions">
                            <button type="button" class="icon-btn" data-action="note" data-id="${t.id}" title="Add Progress Note" aria-label="Add note to ${escapeHtml(t.title)}">${ICONS.note}</button>
                            <button type="button" class="icon-btn" data-action="view" data-id="${t.id}" title="View Details & History" aria-label="View details for ${escapeHtml(t.title)}">${ICONS.eye}</button>
                            <button type="button" class="icon-btn" data-action="edit" data-id="${t.id}" title="Edit Task" aria-label="Edit ${escapeHtml(t.title)}">${ICONS.edit}</button>
                            <button type="button" class="icon-btn row-more-btn" data-action="more" data-id="${t.id}" title="Add Sub-task, Mark as Done, or Delete" aria-label="More actions for ${escapeHtml(t.title)}" aria-haspopup="menu" aria-expanded="false">${ICONS.moreVertical}</button>
                            ${rowSubtaskArrowHtml(t, isExpanded)}
                        </div>
                    </td>
                </tr>
                ${
                    isExpanded
                        ? `<tr class="subtask-drawer-row ${priorityRowClass(t.priority)}" data-subtask-row-for="${t.id}">
                            <td colspan="6">${subtaskPanelHtml(t, { tz, readOnly: false, editingSubtaskId: editingSubId, updatingSubtaskId: updatingSubId, showHeader: false, showQuickAdd: false })}</td>
                           </tr>`
                        : ''
                }`;
            })
            .join('');

        const mobileCards = tasks
            .map((t) => {
                const overdue = isDueOverdue(t.due_date, t.status, tz);
                const isExpanded = (t.subtask_count || 0) > 0 && expandedSubtaskTaskIds.has(t.id);
                const editingSubId = editingSubtaskByTask.get(String(t.id)) || null;
                const updatingSubId = updatingSubtaskByTask.get(String(t.id)) || null;
                const toggleBtn = subtaskToggleBtnHtml(t, isExpanded, { allowEmpty: false });
                return `
                <article class="task-card ${priorityRowClass(t.priority)}" data-task-id="${t.id}">
                    <div class="task-card__top">
                        <div class="task-card__badges">
                            ${inlinePriorityControlHtml(t)}
                            ${inlineStatusControlHtml(t)}
                        </div>
                        ${t.category_name ? `<span class="category-tag">${escapeHtml(t.category_name)}</span>` : ''}
                    </div>

                    <h3 class="task-card__title">
                        <button type="button" class="task-title-btn" style="font-size:15px;" data-action="view" data-id="${t.id}">${escapeHtml(t.title)}</button>
                    </h3>

                    <div class="task-card__dates">
                        <span>Start: <strong>${escapeHtml(t.start_date_formatted || 'Not set')}</strong></span>
                        ${t.due_date_formatted ? `<span class="${overdue ? 'due-pill--overdue' : ''}">Due: <strong>${escapeHtml(t.due_date_formatted)}</strong></span>` : ''}
                    </div>

                    ${renderCardNoteHtml(t, { showMeta: true })}

                    ${toggleBtn ? `<div class="task-card__submeta">${toggleBtn}</div>` : ''}

                    ${isExpanded ? subtaskPanelHtml(t, { tz, readOnly: false, editingSubtaskId: editingSubId, updatingSubtaskId: updatingSubId, showHeader: false, showQuickAdd: false }) : ''}

                    <div class="task-card__actions">
                        <button type="button" class="btn btn--success btn--sm" data-action="complete" data-id="${t.id}">${ICONS.check}<span>Mark Done</span></button>
                        <button type="button" class="btn btn--secondary btn--sm" data-action="note" data-id="${t.id}">${ICONS.note}<span>+ Note</span></button>
                        <div class="task-card__actions-row">
                            <button type="button" class="btn btn--ghost btn--sm" data-action="add-subtask" data-id="${t.id}">${ICONS.plus}<span>Sub-task</span></button>
                            <button type="button" class="btn btn--ghost btn--sm" data-action="view" data-id="${t.id}">${ICONS.eye}<span>Details</span></button>
                            <button type="button" class="btn btn--ghost btn--sm" data-action="edit" data-id="${t.id}">${ICONS.edit}<span>Edit</span></button>
                            <button type="button" class="btn btn--danger-outline btn--sm" data-action="delete" data-id="${t.id}">${ICONS.trash}<span>Delete</span></button>
                        </div>
                    </div>
                </article>`;
            })
            .join('');

        resultsEl.innerHTML = `
            <div class="task-table-wrap">
                <table class="task-table">
                    <thead>
                        <tr>
                            <th>Task Name</th>
                            <th>Priority</th>
                            <th>Status</th>
                            <th>Start Date</th>
                            <th>Notes / Latest Update</th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                    <tbody>${desktopRows}</tbody>
                </table>
            </div>
            <div class="task-cards-list">${mobileCards}</div>
        `;

        const taskMap = new Map(tasks.map((t) => [String(t.id), t]));

        // Sub-task dropdown toggle buttons
        resultsEl.querySelectorAll('[data-subtask-toggle]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const taskId = Number(btn.getAttribute('data-subtask-toggle'));
                if (!taskId) return;
                const task = taskMap.get(String(taskId));
                if (expandedSubtaskTaskIds.has(taskId)) {
                    expandedSubtaskTaskIds.delete(taskId);
                    editingSubtaskByTask.delete(String(taskId));
                    updatingSubtaskByTask.delete(String(taskId));
                    renderRows(tasks);
                } else {
                    expandedSubtaskTaskIds.add(taskId);
                    renderRows(tasks);
                    if (task && (task.subtask_count || 0) === 0) {
                        resultsEl.querySelector(`[data-subtask-add-form="${taskId}"] .subtask-quick-add__title`)?.focus();
                    }
                }
            });
        });

        wireSubtaskPanelEvents(resultsEl, {
            editingSubtaskByTask,
            updatingSubtaskByTask,
            onMutated: onRefreshAll,
            onUiUpdate: () => renderRows(tasks),
        });

        // Inline priority change
        resultsEl.querySelectorAll('[data-inline-priority]').forEach((sel) => {
            sel.addEventListener('change', async () => {
                const id = sel.getAttribute('data-inline-priority');
                const newPrio = sel.value;
                sel.disabled = true;
                try {
                    await apiRequest('api/tasks.php', {
                        method: 'PUT',
                        body: { id: Number(id), priority: newPrio },
                    });
                    showToast(`Priority updated to ${newPrio}.`, 'success');
                    onRefreshAll();
                } catch (err) {
                    showToast(err.message, 'error');
                    loadTasks();
                }
            });
        });

        // Inline status change
        resultsEl.querySelectorAll('[data-inline-status]').forEach((sel) => {
            sel.addEventListener('change', async () => {
                const id = sel.getAttribute('data-inline-status');
                const newStatus = sel.value;
                sel.disabled = true;
                try {
                    await apiRequest('api/tasks.php', {
                        method: 'PUT',
                        body: { id: Number(id), status: newStatus },
                    });
                    showToast(`Status updated to ${newStatus}.`, 'success');
                    onRefreshAll();
                } catch (err) {
                    showToast(err.message, 'error');
                    loadTasks();
                }
            });
        });

        // Action buttons
        resultsEl.querySelectorAll('[data-action]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const action = btn.getAttribute('data-action');
                const id = btn.getAttribute('data-id');
                const task = taskMap.get(String(id));
                if (!task) return;

                if (action === 'view') {
                    openTaskDetailDrawer({
                        taskId: task.id,
                        currentMonthLabel: state.kpis?.current_month_label,
                        categories: state.categories,
                        timezone: state.settings.app_timezone,
                        onChanged: onRefreshAll,
                    });
                } else if (action === 'note') {
                    openQuickNoteModal({ task, onAdded: onRefreshAll });
                } else if (action === 'add-subtask') {
                    openQuickSubtaskModal({ task, onAdded: onRefreshAll });
                } else if (action === 'edit') {
                    openTaskFormModal({
                        task,
                        categories: state.categories,
                        timezone: state.settings.app_timezone,
                        onSaved: onRefreshAll,
                    });
                } else if (action === 'complete') {
                    openCompleteConfirmModal({
                        task,
                        currentMonthLabel: state.kpis?.current_month_label,
                        onConfirmed: onRefreshAll,
                    });
                } else if (action === 'more') {
                    toggleRowActionMenu(btn, {
                        onAddSubtask: () => openQuickSubtaskModal({ task, onAdded: onRefreshAll }),
                        onDone: () =>
                            openCompleteConfirmModal({
                                task,
                                currentMonthLabel: state.kpis?.current_month_label,
                                onConfirmed: onRefreshAll,
                            }),
                        onDelete: () =>
                            openDeleteConfirmModal({
                                task,
                                onDeleted: onRefreshAll,
                            }),
                    });
                } else if (action === 'delete') {
                    openDeleteConfirmModal({
                        task,
                        onDeleted: onRefreshAll,
                    });
                }
            });
        });
    };

    const loadTasks = async () => {
        syncClearBtn();
        try {
            const data = await apiRequest('api/tasks.php', {
                params: {
                    scope: 'active',
                    search: f.search,
                    priority: f.priority,
                    status: fixedStatus || f.status,
                    exclude_status: !fixedStatus && excludeOnHold ? 'On Hold' : '',
                    category: f.category,
                    sort: f.sort,
                    dir: f.dir,
                },
            });
            renderRows(data.tasks || []);
        } catch (err) {
            resultsEl.innerHTML = `<div class="empty-state"><div class="alert alert--danger">${escapeHtml(err.message)}</div></div>`;
        }
    };

    const searchInput = container.querySelector('#active-search-input');
    const prioFilter = container.querySelector('#active-priority-filter');
    const statusFilter = container.querySelector('#active-status-filter');
    const catFilter = container.querySelector('#active-category-filter');
    const sortSelect = container.querySelector('#active-sort-select');
    const sortDirBtn = container.querySelector('#active-sort-dir');

    const syncFilterInputs = () => {
        if (searchInput) searchInput.value = f.search;
        if (prioFilter) prioFilter.value = f.priority;
        if (statusFilter) statusFilter.value = f.status;
        if (catFilter) catFilter.value = f.category;
        if (sortSelect) sortSelect.value = f.sort;
        if (sortDirBtn) {
            const dirLabel =
                f.sort === 'priority'
                    ? f.dir === 'asc'
                        ? 'Highest to Low'
                        : 'Low to Highest'
                    : f.dir === 'asc'
                      ? 'Ascending'
                      : 'Descending';
            sortDirBtn.title = `Sort direction: ${dirLabel} (click to toggle)`;
            sortDirBtn.setAttribute('aria-label', `Sort direction: ${dirLabel}. Click to toggle.`);
        }
        container.querySelectorAll('[data-qfilter]').forEach((b) => {
            const key = b.getAttribute('data-qfilter');
            const isMatch =
                (key === 'all' && !f.priority && !f.status) ||
                (key === 'highest' && f.priority === 'Highest' && !f.status) ||
                (key === 'high' && f.priority === 'High' && !f.status) ||
                (key === 'in_progress' && f.status === 'In Progress') ||
                (key === 'not_started' && f.status === 'Not Started') ||
                (key === 'on_hold' && f.status === 'On Hold');
            b.className = `btn btn--xs ${isMatch ? 'btn--primary' : 'btn--secondary'}`;
        });
    };

    searchInput?.addEventListener(
        'input',
        debounce(() => {
            f.search = searchInput.value.trim();
            loadTasks();
        }, 220)
    );

    prioFilter?.addEventListener('change', () => {
        f.priority = prioFilter.value;
        syncFilterInputs();
        loadTasks();
    });
    statusFilter?.addEventListener('change', () => {
        f.status = statusFilter.value;
        syncFilterInputs();
        loadTasks();
    });
    catFilter?.addEventListener('change', () => {
        f.category = catFilter.value;
        syncFilterInputs();
        loadTasks();
    });
    sortSelect?.addEventListener('change', () => {
        f.sort = sortSelect.value;
        f.dir = f.sort === 'updated_at' ? 'desc' : 'asc';
        syncFilterInputs();
        loadTasks();
    });
    sortDirBtn?.addEventListener('click', () => {
        f.dir = f.dir === 'asc' ? 'desc' : 'asc';
        syncFilterInputs();
        loadTasks();
    });
    clearBtn?.addEventListener('click', () => {
        f.search = '';
        f.priority = '';
        if (!fixedStatus) f.status = '';
        f.category = '';
        syncFilterInputs();
        loadTasks();
    });

    container.querySelectorAll('[data-qfilter]').forEach((pill) => {
        pill.addEventListener('click', () => {
            const key = pill.getAttribute('data-qfilter');
            f.priority = '';
            f.status = '';
            if (key === 'highest') f.priority = 'Highest';
            else if (key === 'high') f.priority = 'High';
            else if (key === 'in_progress') f.status = 'In Progress';
            else if (key === 'not_started') f.status = 'Not Started';
            else if (key === 'on_hold') f.status = 'On Hold';
            syncFilterInputs();
            loadTasks();
        });
    });

    syncFilterInputs();
    loadTasks();
    return { reload: loadTasks };
}

/**
 * 1. Dashboard View
 */
export function renderDashboardView(mainEl, state, handlers) {
    const k = state.kpis || {};
    const monthLabel = k.current_month_label || 'This Month';

    mainEl.innerHTML = `
        <header class="page-header page-header--dashboard">
            <div>
                <h1 class="page-header__title">Dashboard</h1>
                <p class="page-header__desc">${escapeHtml(state.settings?.app_subtitle || 'Engineering & Process Improvement Workspace')}</p>
            </div>
            <div class="header-kpis" aria-label="Task summary statistics">
                <button type="button" class="kpi-card kpi-card--compact" data-kpi-action="all">
                    <div class="kpi-card__top">
                        <span class="kpi-card__label">Total Active Tasks</span>
                        <span class="kpi-dot kpi-dot--slate" aria-hidden="true"></span>
                    </div>
                    <div class="kpi-card__value" id="kpi-total-active">${Number(k.total_active || 0)}</div>
                    <div class="kpi-card__meta">Ongoing projects</div>
                </button>

                <button type="button" class="kpi-card kpi-card--compact" data-kpi-action="history">
                    <div class="kpi-card__top">
                        <span class="kpi-card__label">Completed This Month</span>
                        <span class="kpi-dot kpi-dot--green" aria-hidden="true"></span>
                    </div>
                    <div class="kpi-card__value" id="kpi-completed-month">${Number(k.completed_this_month || 0)}</div>
                    <div class="kpi-card__meta">${escapeHtml(monthLabel)}</div>
                </button>
            </div>
            <div class="page-header__actions">
                <button type="button" id="dash-import-btn" class="btn btn--secondary">
                    ${ICONS.upload}
                    <span>Import CSV</span>
                </button>
                <button type="button" id="dash-add-task-btn" class="btn btn--primary">
                    ${ICONS.plus}
                    <span>Add New Task</span>
                </button>
            </div>
        </header>

        <div id="dashboard-board-mount"></div>
    `;

    mainEl.querySelector('#dash-add-task-btn')?.addEventListener('click', () => {
        openTaskFormModal({
            categories: state.categories,
            timezone: state.settings.app_timezone,
            onSaved: handlers.refreshAll,
        });
    });

    mainEl.querySelector('#dash-import-btn')?.addEventListener('click', () => {
        handlers.navigate('settings');
    });

    const mountEl = mainEl.querySelector('#dashboard-board-mount');
    const board = mountActiveTaskBoard(mountEl, state, {
        title: 'Active Task Board',
        showQuickPills: false,
        excludeOnHold: true,
        onRefreshAll: handlers.refreshAll,
    });

    mainEl.querySelectorAll('[data-kpi-action]').forEach((card) => {
        card.addEventListener('click', () => {
            const act = card.getAttribute('data-kpi-action');
            if (act === 'history') {
                handlers.navigate('history');
                return;
            }
            state.activeFilters.priority = '';
            state.activeFilters.status = '';
            renderDashboardView(mainEl, state, handlers);
        });
    });

    return board;
}

/**
 * 2. Active Tasks View
 */
export function renderActiveTasksView(mainEl, state, handlers) {
    mainEl.innerHTML = `
        <header class="page-header">
            <div>
                <h1 class="page-header__title">Active Tasks</h1>
                <p class="page-header__desc">Manage priorities, update statuses inline, log timestamped progress notes, and mark completed tasks done.</p>
            </div>
            <div class="page-header__actions">
                <button type="button" id="active-export-btn" class="btn btn--secondary">
                    ${ICONS.download}
                    <span>Export Active CSV</span>
                </button>
                <button type="button" id="active-add-task-btn" class="btn btn--primary">
                    ${ICONS.plus}
                    <span>Add New Task</span>
                </button>
            </div>
        </header>
        <div id="active-board-mount"></div>
    `;

    mainEl.querySelector('#active-export-btn')?.addEventListener('click', () => {
        downloadCsvExport('active');
    });

    mainEl.querySelector('#active-add-task-btn')?.addEventListener('click', () => {
        openTaskFormModal({
            categories: state.categories,
            timezone: state.settings.app_timezone,
            onSaved: handlers.refreshAll,
        });
    });

    const mountEl = mainEl.querySelector('#active-board-mount');
    return mountActiveTaskBoard(mountEl, state, {
        title: 'All Ongoing Tasks',
        showQuickPills: true,
        excludeOnHold: true,
        onRefreshAll: handlers.refreshAll,
    });
}

/**
 * 2b. On Hold Tasks View
 */
export function renderOnHoldTasksView(mainEl, state, handlers) {
    mainEl.innerHTML = `
        <header class="page-header">
            <div>
                <h1 class="page-header__title">On Hold Tasks</h1>
                <p class="page-header__desc">Tasks temporarily paused or waiting on external decisions, materials, or test results.</p>
            </div>
            <div class="page-header__actions">
                <button type="button" id="on-hold-export-btn" class="btn btn--secondary">
                    ${ICONS.download}
                    <span>Export On Hold CSV</span>
                </button>
                <button type="button" id="on-hold-add-task-btn" class="btn btn--primary">
                    ${ICONS.plus}
                    <span>Add New Task</span>
                </button>
            </div>
        </header>
        <div id="on-hold-board-mount"></div>
    `;

    mainEl.querySelector('#on-hold-export-btn')?.addEventListener('click', () => {
        downloadCsvExport('on_hold');
    });

    mainEl.querySelector('#on-hold-add-task-btn')?.addEventListener('click', () => {
        openTaskFormModal({
            categories: state.categories,
            timezone: state.settings.app_timezone,
            defaultStatus: 'On Hold',
            onSaved: handlers.refreshAll,
        });
    });

    const mountEl = mainEl.querySelector('#on-hold-board-mount');
    return mountActiveTaskBoard(mountEl, state, {
        title: 'Paused & Waiting Tasks',
        showQuickPills: false,
        filterState: state.onHoldFilters,
        fixedStatus: 'On Hold',
        defaultCreateStatus: 'On Hold',
        emptyTitle: 'No tasks on hold right now',
        emptyFilteredTitle: 'No matching on-hold tasks',
        emptyDesc: 'Tasks marked as "On Hold" appear here so you can track blockers and resume them anytime.',
        onRefreshAll: handlers.refreshAll,
    });
}

/**
 * 3. Completed History / Dynamic Monthly Archive View
 */
export async function renderHistoryView(mainEl, state, handlers) {
    const hf = state.historyFilters;
    const catOptions = [
        `<option value="">All Categories</option>`,
        ...state.categories.map(
            (c) => `<option value="${c.id}" ${String(hf.category) === String(c.id) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
        ),
        `<option value="uncategorized" ${hf.category === 'uncategorized' ? 'selected' : ''}>Uncategorized</option>`,
    ].join('');

    mainEl.innerHTML = `
        <header class="page-header">
            <div>
                <h1 class="page-header__title">Completed History</h1>
                <p class="page-header__desc">All completed tasks and sub-tasks, automatically organized by completion month and year. Reopen any item without losing its history.</p>
            </div>
            <div class="page-header__actions">
                <button type="button" id="history-export-btn" class="btn btn--secondary">
                    ${ICONS.download}
                    <span>Export Completed CSV</span>
                </button>
            </div>
        </header>

        <div id="history-shell">
            <div class="empty-state"><p class="empty-state__desc">Loading monthly archive...</p></div>
        </div>
    `;

    mainEl.querySelector('#history-export-btn')?.addEventListener('click', () => {
        downloadCsvExport('completed', hf.month || 'all', hf.year || 'all');
    });

    const shellEl = mainEl.querySelector('#history-shell');

    const loadArchive = async () => {
        try {
            const data = await apiRequest('api/archive.php', {
                params: {
                    year: hf.year,
                    month: hf.month,
                    search: hf.search,
                    priority: hf.priority,
                    category: hf.category,
                    sort: hf.sort,
                    dir: hf.dir,
                },
            });

            const years = data.years || [];
            const months = data.months || [];
            const monthOptions = data.month_options || [];
            const selectedYear = data.selected_year || '';
            const selectedMonth = data.selected_month || '';
            if (selectedYear) hf.year = selectedYear;
            if (selectedMonth) hf.month = selectedMonth;
            const tasks = data.tasks || [];

            if (months.length === 0) {
                shellEl.innerHTML = `
                    <div class="board-panel">
                        <div class="empty-state">
                            <div class="empty-state__icon">${ICONS.checkCircle}</div>
                            <h3 class="empty-state__title">No completed tasks or sub-tasks yet</h3>
                            <p class="empty-state__desc">When you mark any task or sub-task as done, it will automatically appear here under its completion month and year.</p>
                            <button type="button" class="btn btn--primary btn--sm" id="hist-go-active">View Active Tasks</button>
                        </div>
                    </div>
                `;
                shellEl.querySelector('#hist-go-active')?.addEventListener('click', () => handlers.navigate('active'));
                return;
            }

            const renderYearPillsHtml = () => {
                return [
                    `<button type="button" class="archive-year-pill ${selectedYear === 'all' ? 'is-active' : ''}" data-year="all">
                        <span>All</span>
                        <span class="archive-year-pill__count">${data.total_completed}</span>
                    </button>`,
                    ...years.map(
                        (y) => `
                        <button type="button" class="archive-year-pill ${selectedYear === y.year ? 'is-active' : ''}" data-year="${escapeHtml(y.year)}">
                            <span>${escapeHtml(y.year)}</span>
                            <span class="archive-year-pill__count">${y.count}</span>
                        </button>`
                    ),
                ].join('');
            };

            const renderMonthButtonsHtml = () => {
                if (selectedYear === 'all') {
                    return [
                        `<button type="button" class="month-btn ${selectedMonth === 'all' ? 'is-active' : ''}" data-year="all" data-month="all">
                            <span>All Completed Months</span>
                            <span class="count-pill">${data.total_completed}</span>
                        </button>`,
                        ...months.map(
                            (m) => `
                            <button type="button" class="month-btn ${selectedYear === m.year && selectedMonth === m.month_num ? 'is-active' : ''}" data-year="${escapeHtml(m.year)}" data-month="${escapeHtml(m.month_num)}">
                                <span>${escapeHtml(m.label)}</span>
                                <span class="count-pill">${m.count}</span>
                            </button>`
                        ),
                    ].join('');
                }

                const yearObj = years.find((y) => y.year === selectedYear);
                const scopedMonths = months.filter((m) => m.year === selectedYear);
                return [
                    `<button type="button" class="month-btn ${selectedMonth === 'all' ? 'is-active' : ''}" data-year="${escapeHtml(selectedYear)}" data-month="all">
                        <span>All of ${escapeHtml(selectedYear)}</span>
                        <span class="count-pill">${yearObj ? yearObj.count : 0}</span>
                    </button>`,
                    ...scopedMonths.map(
                        (m) => `
                        <button type="button" class="month-btn ${selectedMonth === m.month_num ? 'is-active' : ''}" data-year="${escapeHtml(m.year)}" data-month="${escapeHtml(m.month_num)}">
                            <span>${escapeHtml(m.month_name)}</span>
                            <span class="count-pill">${m.count}</span>
                        </button>`
                    ),
                ].join('');
            };

            const renderYearSelectOptsHtml = () => {
                return [
                    `<option value="all" ${selectedYear === 'all' ? 'selected' : ''}>All Years (${data.total_completed})</option>`,
                    ...years.map(
                        (y) => `<option value="${escapeHtml(y.year)}" ${selectedYear === y.year ? 'selected' : ''}>${escapeHtml(y.year)} (${y.count})</option>`
                    ),
                ].join('');
            };

            const renderMonthSelectOptsHtml = () => {
                const allCount = selectedYear === 'all'
                    ? data.total_completed
                    : (years.find((y) => y.year === selectedYear)?.count ?? 0);
                return [
                    `<option value="all" ${selectedMonth === 'all' ? 'selected' : ''}>All Months (${allCount})</option>`,
                    ...monthOptions.map(
                        (m) => `<option value="${escapeHtml(m.month_num)}" ${selectedMonth === m.month_num ? 'selected' : ''}>${escapeHtml(m.label)} (${m.count})</option>`
                    ),
                ].join('');
            };

            // Ensure toolbar exists once so search typing keeps focus smoothly
            if (!shellEl.querySelector('#archive-results')) {
                shellEl.innerHTML = `
                    <div class="archive-layout">
                        <aside class="month-list-panel" aria-label="Completion years and months">
                            <div class="month-list-panel__title">Year</div>
                            <div class="archive-year-pills" id="archive-year-pills">${renderYearPillsHtml()}</div>
                            <div class="month-list-panel__title" style="margin-top:14px;">Month</div>
                            <div class="month-list" id="archive-month-list">${renderMonthButtonsHtml()}</div>
                        </aside>

                        <div>
                            <section class="board-panel">
                                <div class="board-toolbar">
                                    <div class="board-toolbar__top">
                                        <div class="board-toolbar__title-wrap">
                                            <h2 class="board-toolbar__title" id="archive-month-heading">Archive</h2>
                                            <span class="count-pill" id="archive-count-pill">0</span>
                                        </div>
                                        <button type="button" id="clear-history-filters" class="btn btn--ghost btn--sm hidden">Clear Filters</button>
                                    </div>

                                    <div class="filters-bar filters-bar--history">
                                        <div class="search-box">
                                            ${ICONS.search}
                                            <input id="history-search-input" class="input" type="search" placeholder="Search completed tasks, sub-tasks, or notes..." value="${escapeHtml(hf.search)}" aria-label="Search completed tasks and sub-tasks">
                                        </div>
                                        <select id="history-year-filter" class="select" aria-label="Filter completed tasks by year">${renderYearSelectOptsHtml()}</select>
                                        <select id="history-month-filter" class="select" aria-label="Filter completed tasks by month">${renderMonthSelectOptsHtml()}</select>
                                        <select id="history-priority-filter" class="select" aria-label="Filter completed tasks by priority">
                                            <option value="">All Priorities</option>
                                            ${PRIORITY_LEVELS.map(
                                                (level) => `<option value="${level}" ${hf.priority === level ? 'selected' : ''}>${level}</option>`
                                            ).join('')}
                                        </select>
                                        <select id="history-category-filter" class="select" aria-label="Filter completed tasks by category">${catOptions}</select>
                                        <select id="history-sort-select" class="select" aria-label="Sort completed tasks">
                                            <option value="completed_at" ${hf.sort === 'completed_at' ? 'selected' : ''}>Sort: Completion Date</option>
                                            <option value="start_date" ${hf.sort === 'start_date' ? 'selected' : ''}>Sort: Start Date</option>
                                            <option value="priority" ${hf.sort === 'priority' ? 'selected' : ''}>Sort: Priority</option>
                                            <option value="title" ${hf.sort === 'title' ? 'selected' : ''}>Sort: Alphabetical</option>
                                        </select>
                                    </div>
                                </div>

                                <div id="archive-results"></div>
                            </section>
                        </div>
                    </div>
                `;

                const wireSidebarNav = () => {
                    shellEl.querySelectorAll('#archive-year-pills .archive-year-pill').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            hf.year = btn.getAttribute('data-year');
                            hf.month = 'all';
                            loadArchive();
                        });
                    });
                    shellEl.querySelectorAll('#archive-month-list .month-btn').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            hf.year = btn.getAttribute('data-year');
                            hf.month = btn.getAttribute('data-month');
                            loadArchive();
                        });
                    });
                };
                wireSidebarNav();
                shellEl._wireArchiveSidebar = wireSidebarNav;

                const searchEl = shellEl.querySelector('#history-search-input');
                const yearEl = shellEl.querySelector('#history-year-filter');
                const monthEl = shellEl.querySelector('#history-month-filter');
                const prioEl = shellEl.querySelector('#history-priority-filter');
                const catEl = shellEl.querySelector('#history-category-filter');
                const sortEl = shellEl.querySelector('#history-sort-select');
                const clearBtn = shellEl.querySelector('#clear-history-filters');

                searchEl?.addEventListener(
                    'input',
                    debounce(() => {
                        hf.search = searchEl.value.trim();
                        loadArchive();
                    }, 220)
                );
                yearEl?.addEventListener('change', () => {
                    hf.year = yearEl.value;
                    loadArchive();
                });
                monthEl?.addEventListener('change', () => {
                    hf.month = monthEl.value;
                    loadArchive();
                });
                prioEl?.addEventListener('change', () => {
                    hf.priority = prioEl.value;
                    loadArchive();
                });
                catEl?.addEventListener('change', () => {
                    hf.category = catEl.value;
                    loadArchive();
                });
                sortEl?.addEventListener('change', () => {
                    hf.sort = sortEl.value;
                    hf.dir = hf.sort === 'completed_at' ? 'desc' : 'asc';
                    loadArchive();
                });
                clearBtn?.addEventListener('click', () => {
                    hf.search = '';
                    hf.priority = '';
                    hf.category = '';
                    if (searchEl) searchEl.value = '';
                    if (prioEl) prioEl.value = '';
                    if (catEl) catEl.value = '';
                    loadArchive();
                });
            } else {
                const yearPillsEl = shellEl.querySelector('#archive-year-pills');
                if (yearPillsEl) yearPillsEl.innerHTML = renderYearPillsHtml();
                const monthListEl = shellEl.querySelector('#archive-month-list');
                if (monthListEl) monthListEl.innerHTML = renderMonthButtonsHtml();
                shellEl._wireArchiveSidebar?.();

                const yearSelectEl = shellEl.querySelector('#history-year-filter');
                if (yearSelectEl) yearSelectEl.innerHTML = renderYearSelectOptsHtml();
                const monthSelectEl = shellEl.querySelector('#history-month-filter');
                if (monthSelectEl) monthSelectEl.innerHTML = renderMonthSelectOptsHtml();
            }

            // Update header & clear filter button
            const selectedMonthOpt = monthOptions.find((m) => m.month_num === selectedMonth);
            const headingEl = shellEl.querySelector('#archive-month-heading');
            if (headingEl) {
                if (selectedYear === 'all' && selectedMonth === 'all') {
                    headingEl.textContent = 'All Completed History';
                } else if (selectedYear !== 'all' && selectedMonth === 'all') {
                    headingEl.textContent = `All Completed in ${selectedYear}`;
                } else if (selectedYear === 'all' && selectedMonth !== 'all') {
                    headingEl.textContent = `${selectedMonthOpt?.label || selectedMonth} (All Years)`;
                } else {
                    headingEl.textContent = `${selectedMonthOpt?.label || selectedMonth} ${selectedYear}`;
                }
            }
            const pillEl = shellEl.querySelector('#archive-count-pill');
            if (pillEl) {
                pillEl.textContent = `${tasks.length} ${tasks.length === 1 ? 'item' : 'items'}`;
            }
            const hasFilter = Boolean(hf.search || hf.priority || hf.category);
            shellEl.querySelector('#clear-history-filters')?.classList.toggle('hidden', !hasFilter);

            // Render completed tasks table & mobile cards
            const resultsEl = shellEl.querySelector('#archive-results');
            if (tasks.length === 0) {
                resultsEl.innerHTML = `
                    <div class="empty-state">
                        <h3 class="empty-state__title">No matching completed tasks</h3>
                        <p class="empty-state__desc">Try clearing or adjusting the year, month, or filter criteria.</p>
                    </div>
                `;
                return;
            }

            const renderHistoryResults = () => {
                const tz = state.settings?.app_timezone || 'Asia/Dhaka';
                const desktopRows = tasks
                    .map((t) => {
                        const isSubtask = t.item_type === 'subtask';
                        const entryKey = t.entry_key || `${isSubtask ? 'subtask' : 'task'}-${t.id}`;
                        const isExpanded = !isSubtask && expandedSubtaskTaskIds.has(t.id);
                        const totalSubs = Number(t.subtask_count || 0);
                        const doneSubs = Number(t.subtask_done_count || 0);
                        const historyArrowHtml =
                            !isSubtask && totalSubs > 0
                                ? `<button type="button" class="icon-btn row-subtask-toggle ${doneSubs === totalSubs ? 'is-all-done' : ''}" data-subtask-toggle="${t.id}" aria-expanded="${isExpanded ? 'true' : 'false'}" title="${isExpanded ? 'Hide sub-tasks' : `Show sub-tasks (${doneSubs}/${totalSubs})`}" aria-label="${isExpanded ? 'Hide' : 'Show'} sub-tasks for ${escapeHtml(t.title)}">${ICONS.chevronDown}</button>`
                                : `<span class="row-action-spacer" aria-hidden="true"></span>`;
                        return `
                    <tr class="${priorityRowClass(t.priority)} ${isExpanded ? 'is-subtask-open' : ''} ${isSubtask ? 'archive-row--subtask' : ''}">
                        <td class="col-task-name">
                            <button type="button" class="task-title-btn" data-haction="view" data-entry-key="${escapeHtml(entryKey)}">${escapeHtml(t.title)}</button>
                            <div class="task-submeta">
                                ${isSubtask ? `<span class="badge badge--subtask">Sub-task</span>` : ''}
                                ${statusBadgeHtml('Completed')}
                                ${t.category_name ? `<span class="category-tag">${escapeHtml(t.category_name)}</span>` : ''}
                            </div>
                            ${isSubtask && t.parent_task_title ? `<div class="archive-parent-ref">Parent: ${escapeHtml(t.parent_task_title)}</div>` : ''}
                        </td>
                        <td class="col-priority">${priorityBadgeHtml(t.priority)}</td>
                        <td class="col-date">${t.start_date_formatted ? `<span class="date-text">${escapeHtml(t.start_date_formatted)}</span>` : `<span class="date-text date-text--empty">Not set</span>`}</td>
                        <td class="col-date">
                            <div class="date-text" style="color:var(--green-ink);font-weight:600;">${escapeHtml(t.completed_date_short || '—')}</div>
                            <div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(t.completed_month_label || '')}</div>
                        </td>
                        <td class="col-notes">
                            ${renderNotePreviewHtml(t, { emptyLabel: 'No notes', showTimestamp: false })}
                        </td>
                        <td class="col-actions">
                            <div class="row-actions">
                                <button type="button" class="btn btn--secondary btn--xs" data-haction="reopen" data-entry-key="${escapeHtml(entryKey)}" title="${isSubtask ? 'Reopen sub-task' : 'Reopen to Active Tasks'}">${ICONS.rotateCcw}<span>Reopen</span></button>
                                <button type="button" class="icon-btn" data-haction="view" data-entry-key="${escapeHtml(entryKey)}" title="${isSubtask ? 'View Parent Task' : 'View Full History'}" aria-label="View details for ${escapeHtml(t.title)}">${ICONS.eye}</button>
                                <button type="button" class="icon-btn icon-btn--danger" data-haction="delete" data-entry-key="${escapeHtml(entryKey)}" title="Delete Permanently" aria-label="Delete ${escapeHtml(t.title)}">${ICONS.trash}</button>
                                ${historyArrowHtml}
                            </div>
                        </td>
                    </tr>
                    ${
                        !isSubtask && isExpanded && (t.subtask_count || 0) > 0
                            ? `<tr class="subtask-drawer-row ${priorityRowClass(t.priority)}" data-subtask-row-for="${t.id}">
                                <td colspan="6">${subtaskPanelHtml(t, { tz, readOnly: true, showHeader: false, showQuickAdd: false })}</td>
                               </tr>`
                            : ''
                    }`;
                    })
                    .join('');

                const mobileCards = tasks
                    .map((t) => {
                        const isSubtask = t.item_type === 'subtask';
                        const entryKey = t.entry_key || `${isSubtask ? 'subtask' : 'task'}-${t.id}`;
                        const isExpanded = !isSubtask && expandedSubtaskTaskIds.has(t.id);
                        const toggleBtn = !isSubtask ? subtaskToggleBtnHtml(t, isExpanded, { allowEmpty: false }) : '';
                        return `
                    <article class="task-card ${priorityRowClass(t.priority)} ${isSubtask ? 'archive-row--subtask' : ''}">
                        <div class="task-card__top">
                            <div class="task-card__badges">
                                ${isSubtask ? `<span class="badge badge--subtask">Sub-task</span>` : ''}
                                ${priorityBadgeHtml(t.priority)}
                                ${statusBadgeHtml('Completed')}
                            </div>
                            ${t.category_name ? `<span class="category-tag">${escapeHtml(t.category_name)}</span>` : ''}
                        </div>
                        <h3 class="task-card__title">
                            <button type="button" class="task-title-btn" style="font-size:15px;" data-haction="view" data-entry-key="${escapeHtml(entryKey)}">${escapeHtml(t.title)}</button>
                        </h3>
                        ${isSubtask && t.parent_task_title ? `<div class="archive-parent-ref">Parent: ${escapeHtml(t.parent_task_title)}</div>` : ''}
                        <div class="task-card__dates">
                            <span>Started: <strong>${escapeHtml(t.start_date_formatted || 'Not set')}</strong></span>
                            <span style="color:var(--green-ink);">Completed: <strong>${escapeHtml(t.completed_date_short || '—')}</strong></span>
                        </div>
                        ${renderCardNoteHtml(t, { showMeta: false })}
                        ${toggleBtn ? `<div class="task-card__submeta">${toggleBtn}</div>` : ''}
                        ${!isSubtask && isExpanded && (t.subtask_count || 0) > 0 ? subtaskPanelHtml(t, { tz, readOnly: true, showHeader: false, showQuickAdd: false }) : ''}
                        <div class="task-card__actions">
                            <button type="button" class="btn btn--secondary btn--sm" data-haction="reopen" data-entry-key="${escapeHtml(entryKey)}">${ICONS.rotateCcw}<span>Reopen</span></button>
                            <button type="button" class="btn btn--ghost btn--sm" data-haction="view" data-entry-key="${escapeHtml(entryKey)}">${ICONS.eye}<span>${isSubtask ? 'Parent' : 'History'}</span></button>
                            <div class="task-card__actions-row">
                                <button type="button" class="btn btn--danger-outline btn--sm" data-haction="delete" data-entry-key="${escapeHtml(entryKey)}">${ICONS.trash}<span>Delete Permanently</span></button>
                            </div>
                        </div>
                    </article>`;
                    })
                    .join('');

                resultsEl.innerHTML = `
                    <div class="task-table-wrap">
                        <table class="task-table">
                            <thead>
                                <tr>
                                    <th>Task / Sub-task</th>
                                    <th>Priority</th>
                                    <th>Start Date</th>
                                    <th>Completed Date</th>
                                    <th>Notes / Latest Update</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>${desktopRows}</tbody>
                        </table>
                    </div>
                    <div class="task-cards-list">${mobileCards}</div>
                `;

                resultsEl.querySelectorAll('[data-subtask-toggle]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const taskId = Number(btn.getAttribute('data-subtask-toggle'));
                        if (!taskId) return;
                        if (expandedSubtaskTaskIds.has(taskId)) expandedSubtaskTaskIds.delete(taskId);
                        else expandedSubtaskTaskIds.add(taskId);
                        renderHistoryResults();
                    });
                });

                const entryMap = new Map(
                    tasks.map((t) => [t.entry_key || `${t.item_type === 'subtask' ? 'subtask' : 'task'}-${t.id}`, t])
                );
                resultsEl.querySelectorAll('[data-haction]').forEach((btn) => {
                    btn.addEventListener('click', async () => {
                        const act = btn.getAttribute('data-haction');
                        const item = entryMap.get(btn.getAttribute('data-entry-key') || '');
                        if (!item) return;

                        if (item.item_type === 'subtask') {
                            if (act === 'view') {
                                openTaskDetailDrawer({
                                    taskId: item.parent_task_id,
                                    currentMonthLabel: state.kpis?.current_month_label,
                                    categories: state.categories,
                                    timezone: state.settings.app_timezone,
                                    onChanged: handlers.refreshAll,
                                });
                            } else if (act === 'reopen') {
                                btn.disabled = true;
                                try {
                                    await apiRequest('api/subtasks.php', {
                                        method: 'PUT',
                                        body: { id: item.subtask_id, done: false },
                                    });
                                    showToast('Sub-task reopened.', 'success');
                                    await handlers.refreshAll();
                                } catch (err) {
                                    showToast(err.message, 'error');
                                    btn.disabled = false;
                                }
                            } else if (act === 'delete') {
                                btn.disabled = true;
                                try {
                                    await apiRequest(`api/subtasks.php?id=${encodeURIComponent(item.subtask_id)}`, {
                                        method: 'DELETE',
                                    });
                                    showToast('Sub-task deleted.', 'success');
                                    await handlers.refreshAll();
                                } catch (err) {
                                    showToast(err.message, 'error');
                                    btn.disabled = false;
                                }
                            }
                            return;
                        }

                        if (act === 'view') {
                            openTaskDetailDrawer({
                                taskId: item.id,
                                currentMonthLabel: state.kpis?.current_month_label,
                                categories: state.categories,
                                timezone: state.settings.app_timezone,
                                onChanged: handlers.refreshAll,
                            });
                        } else if (act === 'reopen') {
                            openReopenConfirmModal({
                                task: item,
                                onConfirmed: handlers.refreshAll,
                            });
                        } else if (act === 'delete') {
                            openDeleteConfirmModal({
                                task: item,
                                onDeleted: handlers.refreshAll,
                            });
                        }
                    });
                });
            };
            renderHistoryResults();
        } catch (err) {
            shellEl.innerHTML = `<div class="alert alert--danger">${escapeHtml(err.message)}</div>`;
        }
    };

    await loadArchive();
}

/**
 * 4. Reports & Statistics View
 */
export async function renderReportsView(mainEl, state, handlers) {
    mainEl.innerHTML = `
        <header class="page-header">
            <div>
                <h1 class="page-header__title">Reports &amp; Statistics</h1>
                <p class="page-header__desc">Productivity trends, active priority distribution, and monthly completion totals.</p>
            </div>
            <div class="page-header__actions">
                <button type="button" id="reports-export-btn" class="btn btn--secondary">
                    ${ICONS.download}
                    <span>Export Full CSV</span>
                </button>
            </div>
        </header>
        <div id="reports-body"><p class="empty-state__desc">Generating analytics...</p></div>
    `;

    mainEl.querySelector('#reports-export-btn')?.addEventListener('click', () => {
        downloadCsvExport('all');
    });

    const bodyEl = mainEl.querySelector('#reports-body');

    try {
        const data = await apiRequest('api/reports.php');
        const s = data.summary || {};
        const monthlyTotals = data.monthly_totals || [];

        bodyEl.innerHTML = `
            <section class="kpi-grid kpi-grid--4" aria-label="Overall task totals">
                <div class="kpi-card kpi-card--static">
                    <div class="kpi-card__top"><span class="kpi-card__label">Total Tasks Created</span><span class="kpi-dot kpi-dot--slate"></span></div>
                    <div class="kpi-card__value">${s.total_created || 0}</div>
                    <div class="kpi-card__meta">${s.total_active || 0} currently active</div>
                </div>
                <div class="kpi-card kpi-card--static">
                    <div class="kpi-card__top"><span class="kpi-card__label">Total Completed Tasks</span><span class="kpi-dot kpi-dot--green"></span></div>
                    <div class="kpi-card__value">${s.total_completed || 0}</div>
                    <div class="kpi-card__meta">Archived across months</div>
                </div>
                <div class="kpi-card kpi-card--static">
                    <div class="kpi-card__top"><span class="kpi-card__label">Completion Rate</span><span class="kpi-dot kpi-dot--blue"></span></div>
                    <div class="kpi-card__value">${s.completion_rate || 0}%</div>
                    <div class="kpi-card__meta">Completed vs. created</div>
                </div>
                <div class="kpi-card kpi-card--static">
                    <div class="kpi-card__top"><span class="kpi-card__label">Completed This Month</span><span class="kpi-dot kpi-dot--green"></span></div>
                    <div class="kpi-card__value">${s.completed_this_month || 0}</div>
                    <div class="kpi-card__meta">${escapeHtml(s.current_month_label || '')}</div>
                </div>
            </section>

            <section class="reports-grid">
                <article class="report-card report-card--wide">
                    <div class="report-card__header">
                        <div>
                            <h2 class="report-card__title">Monthly Task Completion Trend</h2>
                            <p class="report-card__sub">Tasks completed per month over the trailing 12-month window</p>
                        </div>
                    </div>
                    <div id="chart-monthly-trend" class="chart-svg-wrap"></div>
                </article>

                <article class="report-card">
                    <div class="report-card__header">
                        <div>
                            <h2 class="report-card__title">Active Tasks by Priority</h2>
                            <p class="report-card__sub">Highest, High, Regular &amp; Low distribution</p>
                        </div>
                    </div>
                    <div id="chart-priority"></div>
                </article>

                <article class="report-card">
                    <div class="report-card__header">
                        <div>
                            <h2 class="report-card__title">Active Tasks by Status</h2>
                            <p class="report-card__sub">Current execution pipeline</p>
                        </div>
                    </div>
                    <div id="chart-status"></div>
                </article>

                <article class="report-card">
                    <div class="report-card__header">
                        <div>
                            <h2 class="report-card__title">Active Tasks by Category</h2>
                            <p class="report-card__sub">Workload spread across engineering areas</p>
                        </div>
                    </div>
                    <div id="chart-category"></div>
                </article>

                <article class="report-card">
                    <div class="report-card__header">
                        <div>
                            <h2 class="report-card__title">Tasks Completed Each Month</h2>
                            <p class="report-card__sub">Click any month to open its archive</p>
                        </div>
                    </div>
                    <div class="import-preview-wrap" style="max-height:260px;">
                        <table class="import-preview-table">
                            <thead>
                                <tr>
                                    <th>Month</th>
                                    <th style="text-align:right;">Completed Tasks</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${monthlyTotals
                                    .map(
                                        (m) => `
                                    <tr>
                                        <td>
                                            <button type="button" class="task-title-btn" data-jump-month="${escapeHtml(m.ym)}">${escapeHtml(m.label)}</button>
                                        </td>
                                        <td style="text-align:right;font-weight:700;" class="tabular-nums">${m.count}</td>
                                    </tr>`
                                    )
                                    .join('')}
                            </tbody>
                        </table>
                    </div>
                </article>
            </section>
        `;

        renderMonthlyTrendChart(bodyEl.querySelector('#chart-monthly-trend'), data.monthly_trend || []);
        renderBreakdownBars(
            bodyEl.querySelector('#chart-priority'),
            data.active_by_priority || [],
            s.total_active || 0,
            (item) => PRIORITY_META[item.key]?.progressClass || 'progress-fill--blue'
        );
        renderBreakdownBars(
            bodyEl.querySelector('#chart-status'),
            data.active_by_status || [],
            s.total_active || 0,
            (item) => {
                if (item.key === 'In Progress') return 'progress-fill--progress';
                if (item.key === 'On Hold') return 'progress-fill--hold';
                return 'progress-fill--grey';
            }
        );
        renderBreakdownBars(
            bodyEl.querySelector('#chart-category'),
            data.active_by_category || [],
            s.total_active || 0,
            () => 'progress-fill--navy'
        );

        bodyEl.querySelectorAll('[data-jump-month]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const ym = btn.getAttribute('data-jump-month') || '';
                state.historyFilters.year = /^\d{4}-\d{2}$/.test(ym) ? ym.slice(0, 4) : '';
                state.historyFilters.month = /^\d{4}-\d{2}$/.test(ym) ? ym.slice(5, 7) : ym;
                handlers.navigate('history');
            });
        });
    } catch (err) {
        bodyEl.innerHTML = `<div class="alert alert--danger">${escapeHtml(err.message)}</div>`;
    }
}

/**
 * 5. Settings, Google Sheets CSV Migration, Export & Security View
 */
export async function renderSettingsView(mainEl, state, handlers) {
    mainEl.innerHTML = `
        <header class="page-header">
            <div>
                <h1 class="page-header__title">Settings &amp; Data Migration</h1>
                <p class="page-header__desc">Import tasks from Google Sheets CSV, export backups, manage categories, and configure workspace preferences.</p>
            </div>
        </header>
        <div id="settings-body"><p class="empty-state__desc">Loading settings...</p></div>
    `;

    const bodyEl = mainEl.querySelector('#settings-body');

    const loadSettings = async () => {
        try {
            const data = await apiRequest('api/settings.php');
            const cfg = data.settings || state.settings;
            const categories = data.categories || [];
            const timezones = data.timezones || ['Asia/Dhaka', 'UTC'];
            state.categories = categories;
            state.settings = cfg;

            let previewRows = [];

            const renderPreviewArea = () => {
                const area = bodyEl.querySelector('#csv-preview-area');
                if (!area) return;
                if (previewRows.length === 0) {
                    area.innerHTML = '';
                    return;
                }
                const selectedCount = previewRows.filter((r) => r.selected).length;
                const dupCount = previewRows.filter((r) => r.is_duplicate).length;

                area.innerHTML = `
                    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:8px;">
                        <div style="font-size:13px;color:var(--ink-secondary);">
                            Parsed <strong>${previewRows.length}</strong> row(s): <strong>${previewRows.length - dupCount}</strong> new, <strong>${dupCount}</strong> duplicate(s) unchecked by default.
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            <button type="button" id="csv-select-nondup" class="btn btn--secondary btn--xs">Select Non-Duplicates</button>
                            <button type="button" id="csv-clear-preview" class="btn btn--ghost btn--xs">Cancel Preview</button>
                        </div>
                    </div>

                    <div class="import-preview-wrap">
                        <table class="import-preview-table">
                            <thead>
                                <tr>
                                    <th style="width:36px;"><input type="checkbox" id="csv-toggle-all" aria-label="Toggle all rows"></th>
                                    <th>Task Name</th>
                                    <th>Rank</th>
                                    <th>Status</th>
                                    <th>Start Date</th>
                                    <th>Notes / Updates</th>
                                    <th>Check</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${previewRows
                                    .map(
                                        (r, idx) => `
                                    <tr class="${r.is_duplicate ? 'import-row--duplicate' : ''}">
                                        <td><input type="checkbox" data-csv-check="${idx}" ${r.selected ? 'checked' : ''} aria-label="Import ${escapeHtml(r.title)}"></td>
                                        <td><strong>${escapeHtml(r.title)}</strong>${r.category_name ? `<div><span class="category-tag">${escapeHtml(r.category_name)}</span></div>` : ''}</td>
                                        <td>${priorityBadgeHtml(r.priority)}</td>
                                        <td>${statusBadgeHtml(r.status)}</td>
                                        <td class="tabular-nums">${escapeHtml(r.start_date || '—')}</td>
                                        <td style="max-width:260px;overflow-wrap:anywhere;">${escapeHtml(r.note || '—')}</td>
                                        <td>
                                            ${
                                                r.is_duplicate
                                                    ? `<span style="color:var(--amber-ink);font-weight:600;">${escapeHtml(r.duplicate_reason)}</span>`
                                                    : `<span style="color:var(--green-ink);font-weight:600;">Ready</span>`
                                            }
                                            ${r.warnings?.length ? `<div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(r.warnings.join('; '))}</div>` : ''}
                                        </td>
                                    </tr>`
                                    )
                                    .join('')}
                            </tbody>
                        </table>
                    </div>

                    <div style="display:flex;justify-content:flex-end;gap:10px;">
                        <button type="button" id="csv-confirm-import-btn" class="btn btn--primary" ${selectedCount === 0 ? 'disabled' : ''}>
                            ${ICONS.check}
                            <span>Confirm Import (${selectedCount} task${selectedCount === 1 ? '' : 's'})</span>
                        </button>
                    </div>
                `;

                const confirmBtn = area.querySelector('#csv-confirm-import-btn');
                const updateCount = () => {
                    const n = previewRows.filter((x) => x.selected).length;
                    if (confirmBtn) {
                        confirmBtn.disabled = n === 0;
                        confirmBtn.innerHTML = `${ICONS.check}<span>Confirm Import (${n} task${n === 1 ? '' : 's'})</span>`;
                    }
                };

                area.querySelectorAll('[data-csv-check]').forEach((cb) => {
                    cb.addEventListener('change', () => {
                        const i = Number(cb.getAttribute('data-csv-check'));
                        previewRows[i].selected = cb.checked;
                        updateCount();
                    });
                });

                area.querySelector('#csv-toggle-all')?.addEventListener('change', (e) => {
                    const checked = e.target.checked;
                    previewRows.forEach((r) => {
                        r.selected = checked;
                    });
                    renderPreviewArea();
                });

                area.querySelector('#csv-select-nondup')?.addEventListener('click', () => {
                    previewRows.forEach((r) => {
                        r.selected = !r.is_duplicate;
                    });
                    renderPreviewArea();
                });

                area.querySelector('#csv-clear-preview')?.addEventListener('click', () => {
                    previewRows = [];
                    renderPreviewArea();
                });

                confirmBtn?.addEventListener('click', async () => {
                    const chosen = previewRows.filter((r) => r.selected);
                    if (chosen.length === 0) return;
                    confirmBtn.disabled = true;
                    confirmBtn.textContent = 'Importing...';
                    try {
                        const res = await apiRequest('api/import_export.php?action=confirm', {
                            method: 'POST',
                            body: { rows: chosen },
                        });
                        showToast(res.message || 'CSV import completed.', 'success');
                        previewRows = [];
                        renderPreviewArea();
                        await handlers.refreshAll();
                    } catch (err) {
                        showToast(err.message, 'error');
                        updateCount();
                    }
                });
            };

            bodyEl.innerHTML = `
                <div class="settings-grid">
                    <!-- Google Sheets CSV Import -->
                    <section class="settings-card settings-card--full">
                        <div>
                            <h2 class="settings-card__title">Import Tasks from Google Sheets (CSV)</h2>
                            <p class="settings-card__desc">
                                In Google Sheets, click <strong>File &rarr; Download &rarr; Comma Separated Values (.csv)</strong>.
                                Recognized columns: <code>Task Name</code>, <code>Rank</code>, <code>Status</code>, <code>Start date</code>, <code>Notes/Updates</code> (plus optional <code>Category</code> &amp; <code>Due Date</code>).
                            </p>
                        </div>

                        <form id="csv-preview-form" class="import-dropzone">
                            <div class="field--row">
                                <div class="field">
                                    <label class="field__label" for="csv-file-input">Select Exported CSV File</label>
                                    <input class="input" id="csv-file-input" name="csv_file" type="file" accept=".csv,text/csv">
                                </div>
                                <div class="field">
                                    <label class="field__label" for="csv-date-format">Sheet Date Format</label>
                                    <select class="select" id="csv-date-format" name="date_format">
                                        <option value="m/d/Y" ${cfg.csv_date_format === 'm/d/Y' ? 'selected' : ''}>MM/DD/YYYY (Google Sheets Default)</option>
                                        <option value="d/m/Y" ${cfg.csv_date_format === 'd/m/Y' ? 'selected' : ''}>DD/MM/YYYY</option>
                                        <option value="Y-m-d" ${cfg.csv_date_format === 'Y-m-d' ? 'selected' : ''}>YYYY-MM-DD (ISO)</option>
                                    </select>
                                </div>
                            </div>

                            <details>
                                <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--accent-ink);">Or paste raw CSV text instead of uploading a file</summary>
                                <div class="field" style="margin-top:10px;">
                                    <textarea class="textarea" id="csv-paste-input" rows="4" placeholder="Task Name,Rank,Status,Start date,Notes/Updates&#10;Double Flaring of Service Pipe,Highest,In progress,10/12/2026,Waiting for samples"></textarea>
                                </div>
                            </details>

                            <div id="csv-error-box" class="alert alert--danger hidden" role="alert"></div>

                            <div>
                                <button type="submit" id="csv-preview-btn" class="btn btn--primary">${ICONS.upload}<span>Review &amp; Preview Import</span></button>
                            </div>
                        </form>

                        <div id="csv-preview-area"></div>
                    </section>

                    <!-- CSV & JSON Backup -->
                    <section class="settings-card">
                        <div>
                            <h2 class="settings-card__title">Export &amp; Backup</h2>
                            <p class="settings-card__desc">Download UTF-8 CSV sheets for Excel / Google Sheets, or export a full JSON backup of your browser workspace.</p>
                        </div>
                        <div style="display:flex;flex-direction:column;gap:10px;">
                            <button type="button" class="btn btn--secondary" data-export-csv="active">
                                ${ICONS.download}
                                <span>Download Active Tasks (.csv)</span>
                            </button>
                            <button type="button" class="btn btn--secondary" data-export-csv="completed">
                                ${ICONS.download}
                                <span>Download Completed History (.csv)</span>
                            </button>
                            <button type="button" class="btn btn--primary" data-export-csv="all">
                                ${ICONS.download}
                                <span>Download Complete Task Backup (.csv)</span>
                            </button>
                            <hr style="border:0;border-top:1px solid var(--border-subtle);margin:4px 0;">
                            <button type="button" id="json-backup-btn" class="btn btn--secondary">
                                ${ICONS.download}
                                <span>Export Full Workspace Backup (.json)</span>
                            </button>
                            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                                <input id="json-restore-input" type="file" accept=".json,application/json" class="hidden" aria-label="Restore JSON backup file">
                                <button type="button" id="json-restore-btn" class="btn btn--secondary" style="flex:1;">
                                    ${ICONS.upload}
                                    <span>Restore from JSON Backup</span>
                                </button>
                                <button type="button" id="load-sample-btn" class="btn btn--ghost btn--sm">Load Sample Tasks</button>
                            </div>
                        </div>
                    </section>

                    <!-- General Workspace & Timezone Settings -->
                    <section class="settings-card">
                        <div>
                            <h2 class="settings-card__title">Workspace &amp; Timezone</h2>
                            <p class="settings-card__desc">Completion months (e.g. Nov 30 vs Dec 1) are calculated in this timezone.</p>
                        </div>
                        <form id="general-settings-form" style="display:flex;flex-direction:column;gap:12px;">
                            <div class="field">
                                <label class="field__label" for="gs-title">Workspace Title</label>
                                <input class="input" id="gs-title" name="app_title" type="text" value="${escapeHtml(cfg.app_title)}" required>
                            </div>
                            <div class="field">
                                <label class="field__label" for="gs-subtitle">Subtitle</label>
                                <input class="input" id="gs-subtitle" name="app_subtitle" type="text" value="${escapeHtml(cfg.app_subtitle)}">
                            </div>
                            <div class="field--row">
                                <div class="field">
                                    <label class="field__label" for="gs-timezone">Timezone</label>
                                    <select class="select" id="gs-timezone" name="app_timezone">
                                        ${timezones.map((tz) => `<option value="${escapeHtml(tz)}" ${tz === cfg.app_timezone ? 'selected' : ''}>${escapeHtml(tz)}</option>`).join('')}
                                    </select>
                                </div>
                                <div class="field">
                                    <label class="field__label" for="gs-csv-fmt">Default CSV Date Format</label>
                                    <select class="select" id="gs-csv-fmt" name="csv_date_format">
                                        <option value="m/d/Y" ${cfg.csv_date_format === 'm/d/Y' ? 'selected' : ''}>MM/DD/YYYY</option>
                                        <option value="d/m/Y" ${cfg.csv_date_format === 'd/m/Y' ? 'selected' : ''}>DD/MM/YYYY</option>
                                        <option value="Y-m-d" ${cfg.csv_date_format === 'Y-m-d' ? 'selected' : ''}>YYYY-MM-DD</option>
                                    </select>
                                </div>
                            </div>
                            <div>
                                <button type="submit" class="btn btn--primary">Save Workspace Settings</button>
                            </div>
                        </form>
                    </section>

                    <!-- Categories Management -->
                    <section class="settings-card">
                        <div>
                            <h2 class="settings-card__title">Task Categories</h2>
                            <p class="settings-card__desc">Optional engineering and manufacturing labels for grouping tasks.</p>
                        </div>
                        <form id="add-category-form" style="display:flex;gap:8px;">
                            <input class="input" id="new-category-name" type="text" placeholder="New category name..." maxlength="80" aria-label="New category name" required>
                            <button type="submit" class="btn btn--primary">${ICONS.plus}<span>Add</span></button>
                        </form>
                        <div class="category-manager-list">
                            ${categories
                                .map(
                                    (c) => `
                                <div class="category-row">
                                    <div>
                                        <div class="category-row__name">${escapeHtml(c.name)}</div>
                                        <div class="category-row__meta">${c.active_tasks} active &bull; ${c.total_tasks} total</div>
                                    </div>
                                    <button type="button" class="icon-btn icon-btn--danger" data-del-cat="${c.id}" data-cat-name="${escapeHtml(c.name)}" title="Delete category" aria-label="Delete ${escapeHtml(c.name)}">${ICONS.trash}</button>
                                </div>`
                                )
                                .join('')}
                        </div>
                    </section>

                    <!-- Password & Account Security -->
                    <section class="settings-card">
                        <div>
                            <h2 class="settings-card__title">Account Security</h2>
                            <p class="settings-card__desc">Signed in as <strong>${escapeHtml(state.user?.username || '')}</strong>. Update your sign-in password anytime.</p>
                        </div>
                        <form id="change-password-form" style="display:flex;flex-direction:column;gap:12px;">
                            <div id="pw-msg-box" class="alert hidden" role="alert"></div>
                            <div class="field">
                                <label class="field__label" for="cp-current">Current Password</label>
                                <input class="input" id="cp-current" name="current_password" type="password" autocomplete="current-password" required>
                            </div>
                            <div class="field">
                                <label class="field__label" for="cp-new">New Password (min 8 chars)</label>
                                <input class="input" id="cp-new" name="new_password" type="password" autocomplete="new-password" minlength="8" required>
                            </div>
                            <div class="field">
                                <label class="field__label" for="cp-confirm">Confirm New Password</label>
                                <input class="input" id="cp-confirm" name="confirm_password" type="password" autocomplete="new-password" minlength="8" required>
                            </div>
                            <div>
                                <button type="submit" class="btn btn--secondary">Update Password</button>
                            </div>
                        </form>
                    </section>
                </div>
            `;

            // CSV & JSON Backup handlers
            bodyEl.querySelectorAll('[data-export-csv]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    downloadCsvExport(btn.getAttribute('data-export-csv') || 'all');
                });
            });

            bodyEl.querySelector('#json-backup-btn')?.addEventListener('click', () => {
                downloadJsonBackup();
                showToast('Full workspace JSON backup downloaded.', 'success');
            });

            const restoreInput = bodyEl.querySelector('#json-restore-input');
            bodyEl.querySelector('#json-restore-btn')?.addEventListener('click', () => {
                restoreInput?.click();
            });
            restoreInput?.addEventListener('change', async () => {
                const file = restoreInput.files?.[0];
                if (!file) return;
                try {
                    const text = await file.text();
                    const res = importWorkspaceBackupJson(text);
                    showToast(res.message || 'Workspace restored.', 'success');
                    await handlers.refreshAll();
                } catch (err) {
                    showToast(err.message, 'error');
                } finally {
                    restoreInput.value = '';
                }
            });

            bodyEl.querySelector('#load-sample-btn')?.addEventListener('click', async () => {
                try {
                    const res = await apiRequest('api/settings.php', {
                        method: 'POST',
                        body: { action: 'load_sample' },
                    });
                    showToast(res.message, 'success');
                    await handlers.refreshAll();
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });

            // CSV Preview Handler
            const csvErr = bodyEl.querySelector('#csv-error-box');
            bodyEl.querySelector('#csv-preview-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                csvErr.classList.add('hidden');
                const fileInput = bodyEl.querySelector('#csv-file-input');
                const pasteInput = bodyEl.querySelector('#csv-paste-input');
                const fmt = bodyEl.querySelector('#csv-date-format').value;
                const btn = bodyEl.querySelector('#csv-preview-btn');

                const hasFile = fileInput.files && fileInput.files.length > 0;
                const pasted = pasteInput ? pasteInput.value.trim() : '';
                if (!hasFile && !pasted) {
                    csvErr.textContent = 'Please select a .csv file or paste CSV data first.';
                    csvErr.classList.remove('hidden');
                    return;
                }

                btn.disabled = true;
                btn.textContent = 'Parsing CSV...';

                try {
                    let res;
                    if (hasFile) {
                        const fd = new FormData();
                        fd.append('csv_file', fileInput.files[0]);
                        fd.append('date_format', fmt);
                        res = await apiRequest('api/import_export.php?action=preview', {
                            method: 'POST',
                            body: fd,
                            isFormData: true,
                        });
                    } else {
                        res = await apiRequest('api/import_export.php?action=preview', {
                            method: 'POST',
                            body: { csv_text: pasted, date_format: fmt },
                        });
                    }
                    previewRows = res.rows || [];
                    renderPreviewArea();
                } catch (err) {
                    csvErr.textContent = err.message;
                    csvErr.classList.remove('hidden');
                } finally {
                    btn.disabled = false;
                    btn.innerHTML = `${ICONS.upload}<span>Review &amp; Preview Import</span>`;
                }
            });

            // General settings save
            bodyEl.querySelector('#general-settings-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fd = new FormData(e.target);
                const payload = Object.fromEntries(fd.entries());
                payload.action = 'update_general';
                try {
                    const res = await apiRequest('api/settings.php', { method: 'POST', body: payload });
                    state.settings = res.settings;
                    handlers.syncBrand();
                    await handlers.refreshKpis();
                    showToast('Workspace settings saved.', 'success');
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });

            // Add category
            bodyEl.querySelector('#add-category-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const input = bodyEl.querySelector('#new-category-name');
                const name = input.value.trim();
                if (!name) return;
                try {
                    await apiRequest('api/settings.php', {
                        method: 'POST',
                        body: { action: 'add_category', name },
                    });
                    showToast(`Category "${name}" added.`, 'success');
                    await loadSettings();
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });

            // Delete category
            bodyEl.querySelectorAll('[data-del-cat]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const id = Number(btn.getAttribute('data-del-cat'));
                    const name = btn.getAttribute('data-cat-name');
                    try {
                        await apiRequest('api/settings.php', {
                            method: 'POST',
                            body: { action: 'delete_category', id },
                        });
                        showToast(`Category "${name}" removed.`, 'success');
                        await loadSettings();
                    } catch (err) {
                        showToast(err.message, 'error');
                    }
                });
            });

            // Password change
            bodyEl.querySelector('#change-password-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const msgBox = bodyEl.querySelector('#pw-msg-box');
                msgBox.classList.add('hidden');
                const fd = new FormData(e.target);
                try {
                    const res = await apiRequest('api/auth.php?action=change_password', {
                        method: 'POST',
                        body: Object.fromEntries(fd.entries()),
                    });
                    e.target.reset();
                    msgBox.className = 'alert alert--success';
                    msgBox.textContent = res.message || 'Password updated.';
                    msgBox.classList.remove('hidden');
                } catch (err) {
                    msgBox.className = 'alert alert--danger';
                    msgBox.textContent = err.message;
                    msgBox.classList.remove('hidden');
                }
            });
        } catch (err) {
            bodyEl.innerHTML = `<div class="alert alert--danger">${escapeHtml(err.message)}</div>`;
        }
    };

    await loadSettings();
}
