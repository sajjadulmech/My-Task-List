/**
 * Main Application Controller: state store, routing, sidebar drawer & KPI synchronization.
 */

import { apiRequest, getBootstrapState, invalidateDbCache } from './api.js';
import { openTaskFormModal, renderAuthScreen } from './modals.js';
import { showToast } from './utils.js';
import {
    renderActiveTasksView,
    renderDashboardView,
    renderHistoryView,
    renderOnHoldTasksView,
    renderReportsView,
    renderSettingsView,
} from './views.js';

const SIDEBAR_COLLAPSED_KEY = 'ptl_sidebar_collapsed_v1';

const bootstrap = getBootstrapState();

const state = {
    authenticated: Boolean(bootstrap.authenticated),
    needsSetup: Boolean(bootstrap.needsSetup),
    user: bootstrap.user || null,
    settings: bootstrap.settings || {
        app_title: 'My Process Task List',
        app_subtitle: 'Engineering & Process Improvement Workspace',
        app_timezone: 'Asia/Dhaka',
        csv_date_format: 'm/d/Y',
    },
    kpis: null,
    categories: [],
    route: 'dashboard',
    activeFilters: {
        search: '',
        priority: '',
        status: '',
        category: '',
        sort: 'priority',
        dir: 'asc',
    },
    onHoldFilters: {
        search: '',
        priority: '',
        status: 'On Hold',
        category: '',
        sort: 'priority',
        dir: 'asc',
    },
    historyFilters: {
        year: '',
        month: '',
        search: '',
        priority: '',
        category: '',
        sort: 'completed_at',
        dir: 'desc',
    },
};

function getRouteFromHash() {
    const raw = window.location.hash.replace(/^#/, '').trim().toLowerCase();
    return ['dashboard', 'active', 'on-hold', 'history', 'reports', 'settings'].includes(raw) ? raw : 'dashboard';
}

function syncBrandAndUser() {
    const title = state.settings?.app_title || 'My Process Task List';
    const sub = state.settings?.app_subtitle || 'Engineering Tracker';
    const tz = state.settings?.app_timezone || 'Asia/Dhaka';

    document.title = `${title} — Personal Task Management`;
    const sbTitle = document.getElementById('sidebar-app-title');
    const sbSub = document.getElementById('sidebar-app-subtitle');
    const mobTitle = document.getElementById('mobile-brand-title');
    if (sbTitle) sbTitle.textContent = title;
    if (sbSub) sbSub.textContent = sub;
    if (mobTitle) mobTitle.textContent = title;

    const disp = state.user?.display_name || state.user?.username || 'User';
    const avatar = document.getElementById('user-avatar');
    const nameEl = document.getElementById('user-display-name');
    const tzEl = document.getElementById('user-timezone-pill');
    if (avatar) avatar.textContent = disp.charAt(0).toUpperCase();
    if (nameEl) nameEl.textContent = disp;
    if (tzEl) tzEl.textContent = tz;
}

function syncNavBadges() {
    const activeBadge = document.getElementById('nav-badge-active');
    const onHoldBadge = document.getElementById('nav-badge-on-hold');
    const compBadge = document.getElementById('nav-badge-completed');
    if (activeBadge && state.kpis) activeBadge.textContent = String(state.kpis.total_active || 0);
    if (onHoldBadge && state.kpis) onHoldBadge.textContent = String(state.kpis.on_hold || 0);
    if (compBadge && state.kpis) compBadge.textContent = String(state.kpis.total_completed || 0);
}

function closeMobileSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const toggleBtn = document.getElementById('mobile-nav-toggle');
    sidebar?.classList.remove('is-open');
    backdrop?.classList.add('hidden');
    toggleBtn?.setAttribute('aria-expanded', 'false');
}

function openMobileSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const toggleBtn = document.getElementById('mobile-nav-toggle');
    sidebar?.classList.add('is-open');
    backdrop?.classList.remove('hidden');
    toggleBtn?.setAttribute('aria-expanded', 'true');
}

function applySidebarCollapsed(collapsed) {
    const sidebar = document.getElementById('app-sidebar');
    const btn = document.getElementById('sidebar-collapse-btn');
    sidebar?.classList.toggle('is-collapsed', collapsed);
    if (btn) {
        const label = collapsed ? 'Expand side menu' : 'Minimize side menu';
        btn.setAttribute('aria-expanded', String(!collapsed));
        btn.setAttribute('aria-label', label);
        btn.title = label;
    }
    try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch {
        // Ignore storage restrictions
    }
}

function loadSidebarCollapsed() {
    try {
        return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
        return false;
    }
}

async function refreshKpis() {
    const data = await apiRequest('api/dashboard.php');
    state.kpis = data.kpis;
    state.categories = data.categories || [];
    if (data.settings) {
        state.settings = data.settings;
    }
    syncBrandAndUser();
    syncNavBadges();

    // Update KPI numbers live if dashboard cards are currently mounted
    const map = {
        'kpi-total-active': state.kpis.total_active,
        'kpi-highest-active': state.kpis.highest_active,
        'kpi-in-progress': state.kpis.in_progress,
        'kpi-not-started': state.kpis.not_started,
        'kpi-completed-month': state.kpis.completed_this_month,
    };
    Object.entries(map).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val ?? 0);
    });
}

async function renderCurrentRoute() {
    const mainEl = document.getElementById('main-content');
    if (!mainEl) return;

    document.querySelectorAll('.nav-item[data-route]').forEach((item) => {
        const isCurrent = item.getAttribute('data-route') === state.route;
        item.classList.toggle('is-active', isCurrent);
        if (isCurrent) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    });

    const handlers = {
        navigate,
        refreshKpis,
        refreshAll,
        syncBrand: syncBrandAndUser,
    };

    if (state.route === 'dashboard') {
        renderDashboardView(mainEl, state, handlers);
    } else if (state.route === 'active') {
        renderActiveTasksView(mainEl, state, handlers);
    } else if (state.route === 'on-hold') {
        renderOnHoldTasksView(mainEl, state, handlers);
    } else if (state.route === 'history') {
        await renderHistoryView(mainEl, state, handlers);
    } else if (state.route === 'reports') {
        await renderReportsView(mainEl, state, handlers);
    } else if (state.route === 'settings') {
        await renderSettingsView(mainEl, state, handlers);
    }
}

async function refreshAll() {
    try {
        await refreshKpis();
        await renderCurrentRoute();
    } catch (err) {
        if (err.status === 401) {
            showAuthGate();
        } else {
            showToast(err.message, 'error');
        }
    }
}

function navigate(route) {
    closeMobileSidebar();
    const targetHash = `#${route}`;
    state.route = route;
    if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
    }
    renderCurrentRoute();
}

function showAuthGate() {
    const fresh = getBootstrapState();
    state.authenticated = false;
    state.needsSetup = fresh.needsSetup;
    state.settings = fresh.settings;
    state.user = null;
    document.getElementById('app-shell')?.classList.add('hidden');
    document.getElementById('auth-screen')?.classList.remove('hidden');

    renderAuthScreen({
        needsSetup: state.needsSetup,
        settings: state.settings,
        onResetWorkspace: () => {
            showAuthGate();
        },
        onAuthenticated: async (user) => {
            state.authenticated = true;
            state.needsSetup = false;
            state.user = user;
            document.getElementById('auth-screen')?.classList.add('hidden');
            document.getElementById('app-shell')?.classList.remove('hidden');
            await startAuthenticatedApp();
        },
    });
}

async function startAuthenticatedApp() {
    document.getElementById('auth-screen')?.classList.add('hidden');
    document.getElementById('app-shell')?.classList.remove('hidden');
    state.route = getRouteFromHash();
    syncBrandAndUser();
    try {
        await refreshKpis();
        await renderCurrentRoute();
    } catch (err) {
        if (err.status === 401) {
            showAuthGate();
        } else {
            showToast(err.message, 'error');
        }
    }
}

function bindGlobalEvents() {
    document.querySelectorAll('.nav-item[data-route]').forEach((btn) => {
        btn.addEventListener('click', () => {
            navigate(btn.getAttribute('data-route'));
        });
    });

    window.addEventListener('hashchange', () => {
        if (!state.authenticated) return;
        const target = getRouteFromHash();
        if (target !== state.route) {
            state.route = target;
            renderCurrentRoute();
        }
    });

    document.getElementById('mobile-nav-toggle')?.addEventListener('click', openMobileSidebar);
    document.getElementById('sidebar-close-btn')?.addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebar-collapse-btn')?.addEventListener('click', () => {
        const sidebar = document.getElementById('app-sidebar');
        const nextCollapsed = !sidebar?.classList.contains('is-collapsed');
        applySidebarCollapsed(nextCollapsed);
    });
    document.getElementById('sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

    document.getElementById('mobile-add-task-btn')?.addEventListener('click', () => {
        openTaskFormModal({
            categories: state.categories,
            timezone: state.settings.app_timezone,
            onSaved: refreshAll,
        });
    });

    document.getElementById('sign-out-btn')?.addEventListener('click', async () => {
        try {
            await apiRequest('api/auth.php?action=logout', { method: 'POST' });
        } catch {
            // Even if session expired, show login screen
        }
        showAuthGate();
    });
}

function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const isSecureOrigin =
        window.location.protocol === 'https:' ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1';
    if (!isSecureOrigin) return;

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
            // Non-blocking: app runs normally without SW support
        });
    });
}

function initApp() {
    if (!document.getElementById('auth-screen')) {
        return;
    }
    applySidebarCollapsed(loadSidebarCollapsed());
    bindGlobalEvents();
    window.addEventListener('storage', (e) => {
        if (e.key !== 'ptl_workspace_v1' && e.key !== 'ptl_session_v1') return;
        invalidateDbCache();
        const fresh = getBootstrapState();
        if (!fresh.authenticated) {
            showAuthGate();
        } else if (state.authenticated) {
            refreshAll();
        } else {
            state.authenticated = true;
            state.needsSetup = false;
            state.user = fresh.user;
            startAuthenticatedApp();
        }
    });
    registerServiceWorker();
    if (state.authenticated) {
        startAuthenticatedApp();
    } else {
        showAuthGate();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
