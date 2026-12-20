/**
 * Client-Side Persistent Storage & API Engine (Static / GitHub Pages).
 * Stores workspace data in localStorage with salted SHA-256 password verification,
 * timezone-aware completion archiving, immutable notes/activity logs, and CSV import/export.
 */

import { PRIORITY_LEVELS, PRIORITY_META, normalizePriorityValue } from './utils.js';

const DB_STORAGE_KEY = 'ptl_workspace_v1';
const SESSION_STORAGE_KEY = 'ptl_session_v1';
const REMEMBER_LOGIN_KEY = 'ptl_remembered_login_v1';
const MAX_CSV_BYTES = 2 * 1024 * 1024;

const DEFAULT_SETTINGS = {
    app_title: 'My Process Task List',
    app_subtitle: 'Engineering & Process Improvement Workspace',
    app_timezone: 'Asia/Dhaka',
    csv_date_format: 'm/d/Y',
};

const PERMANENT_OWNER = {
    id: 1,
    username: 'SajjadME13',
    display_name: 'Engr. Sajjadul Islam Rafi',
    password_hash: 'sha256:9f4c2a8e1b7d3065a2c8e4f1903b7d52:545553ba188120acc4b8fc09a16e766252971cafbf2168b6f55e9fab06b12833',
};

const DEFAULT_CATEGORIES = [
    'Process Development',
    'Cost Savings',
    'Project',
    'RnI',
    'Materials',
    'Tools & Jigs',
    'Others',
];

const LEGACY_CATEGORY_MAP = {
    'process development': 'Process Development',
    'continuous improvement': 'Cost Savings',
    engineering: 'Project',
    'quality & testing': 'RnI',
    'sourcing & procurement': 'Materials',
    'tooling & equipment': 'Tools & Jigs',
    manufacturing: 'Others',
    general: 'Others',
};

const CURRENT_CATEGORIES_VERSION = 2;

const TIMEZONES = [
    'Asia/Dhaka',
    'UTC',
    'Asia/Kolkata',
    'Asia/Singapore',
    'Asia/Tokyo',
    'Asia/Dubai',
    'Europe/London',
    'Europe/Berlin',
    'America/New_York',
    'America/Chicago',
    'America/Los_Angeles',
    'Australia/Sydney',
];

class ApiError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

function nowIso() {
    return new Date().toISOString();
}

function createEmptyDb() {
    const now = nowIso();
    return {
        version: 1,
        categoriesVersion: CURRENT_CATEGORIES_VERSION,
        nextIds: { user: 2, category: DEFAULT_CATEGORIES.length + 1, task: 1, subtask: 1, note: 1, activity: 1 },
        users: [
            {
                ...PERMANENT_OWNER,
                created_at: now,
                last_login_at: null,
            },
        ],
        settings: { ...DEFAULT_SETTINGS },
        categories: DEFAULT_CATEGORIES.map((name, idx) => ({
            id: idx + 1,
            name,
            sort_order: idx + 1,
            created_at: now,
        })),
        tasks: [],
        subtasks: [],
        notes: [],
        activities: [],
    };
}

function migrateCategoriesIfNeeded(db) {
    if (db.categoriesVersion === CURRENT_CATEGORIES_VERSION) {
        return false;
    }

    const now = nowIso();
    const defaultSetLower = new Set(DEFAULT_CATEGORIES.map((c) => c.toLowerCase()));
    const legacyRemoveLower = new Set(
        Object.keys(LEGACY_CATEGORY_MAP).filter((k) => !defaultSetLower.has(k))
    );

    const existingByLower = new Map();
    for (const cat of db.categories) {
        existingByLower.set(String(cat.name || '').trim().toLowerCase(), cat);
    }

    const newCategories = [];
    const targetIdByLower = new Map();

    // Ensure all current default categories exist in exact order
    DEFAULT_CATEGORIES.forEach((name, idx) => {
        const key = name.toLowerCase();
        const existing = existingByLower.get(key);
        const id = existing ? existing.id : db.nextIds.category++;
        const createdAt = existing?.created_at || now;
        newCategories.push({ id, name, sort_order: idx + 1, created_at: createdAt });
        targetIdByLower.set(key, id);
    });

    // Remap tasks pointing to retired legacy default categories
    const legacyIdRemap = new Map();
    for (const cat of db.categories) {
        const key = String(cat.name || '').trim().toLowerCase();
        if (legacyRemoveLower.has(key)) {
            const targetName = LEGACY_CATEGORY_MAP[key];
            const targetId = targetIdByLower.get(targetName.toLowerCase()) ?? null;
            legacyIdRemap.set(cat.id, targetId);
        } else if (!defaultSetLower.has(key)) {
            // Preserve any custom user-created categories
            newCategories.push({
                ...cat,
                sort_order: newCategories.length + 1,
            });
        }
    }

    if (legacyIdRemap.size > 0) {
        for (const t of db.tasks) {
            if (t.category_id && legacyIdRemap.has(t.category_id)) {
                t.category_id = legacyIdRemap.get(t.category_id);
            }
        }
    }

    db.categories = newCategories;
    db.categoriesVersion = CURRENT_CATEGORIES_VERSION;
    return true;
}

let cachedDb = null;
const dtfCache = new Map();

function getCachedFormatter(locale, options) {
    const key = `${locale}|${JSON.stringify(options)}`;
    let fmt = dtfCache.get(key);
    if (!fmt) {
        fmt = new Intl.DateTimeFormat(locale, options);
        dtfCache.set(key, fmt);
    }
    return fmt;
}

export function invalidateDbCache() {
    cachedDb = null;
}

function loadDb() {
    if (cachedDb) return cachedDb;
    try {
        const raw = localStorage.getItem(DB_STORAGE_KEY);
        if (!raw) {
            const fresh = createEmptyDb();
            saveDb(fresh);
            return fresh;
        }
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
            const fresh = createEmptyDb();
            saveDb(fresh);
            return fresh;
        }
        parsed.nextIds = {
            user: 2,
            category: 1,
            task: 1,
            subtask: 1,
            note: 1,
            activity: 1,
            ...(parsed.nextIds || {}),
        };
        parsed.users = Array.isArray(parsed.users) ? parsed.users : [];
        if (parsed.users.length === 0) {
            parsed.users = [
                {
                    ...PERMANENT_OWNER,
                    created_at: nowIso(),
                    last_login_at: null,
                },
            ];
            parsed.nextIds.user = Math.max(parsed.nextIds.user, 2);
            saveDb(parsed);
        }
        parsed.settings = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) };
        parsed.categories = Array.isArray(parsed.categories) ? parsed.categories : [];
        parsed.tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
        parsed.subtasks = Array.isArray(parsed.subtasks) ? parsed.subtasks : [];
        const maxSubtaskId = parsed.subtasks.reduce((max, s) => Math.max(max, Number(s?.id) || 0), 0);
        if (parsed.nextIds.subtask <= maxSubtaskId) {
            parsed.nextIds.subtask = maxSubtaskId + 1;
        }
        let changed = migrateCategoriesIfNeeded(parsed);
        for (const t of parsed.tasks) {
            const normP = normalizePriorityValue(t.priority) || 'Regular';
            if (t.priority !== normP) {
                t.priority = normP;
                changed = true;
            }
        }
        parsed.notes = Array.isArray(parsed.notes) ? parsed.notes : [];
        parsed.activities = Array.isArray(parsed.activities) ? parsed.activities : [];
        cachedDb = parsed;
        if (changed) {
            saveDb(parsed);
        }
        return parsed;
    } catch {
        const fresh = createEmptyDb();
        cachedDb = fresh;
        return fresh;
    }
}

function saveDb(db) {
    cachedDb = db;
    try {
        localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    } catch (err) {
        if (err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014)) {
            throw new ApiError(
                'Browser storage quota exceeded. Export a JSON backup in Settings and remove unused tasks.',
                507
            );
        }
        throw new ApiError('Unable to persist workspace data to browser storage.', 500);
    }
}

function getSessionUserId() {
    try {
        const raw = localStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed.userId === 'number' ? parsed.userId : null;
    } catch {
        return null;
    }
}

function setSessionUserId(userId) {
    if (userId === null) {
        localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ userId, loggedInAt: nowIso() }));
    }
}

function encodeStoredValue(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
}

function decodeStoredValue(encoded) {
    const bin = atob(encoded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
}

export function getRememberedLogin() {
    try {
        const raw = localStorage.getItem(REMEMBER_LOGIN_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(decodeStoredValue(raw));
        if (
            parsed &&
            typeof parsed.username === 'string' &&
            typeof parsed.password === 'string' &&
            parsed.username.length > 0
        ) {
            return { username: parsed.username, password: parsed.password };
        }
        return null;
    } catch {
        return null;
    }
}

function setRememberedLogin(username, password) {
    if (!username || !password) {
        localStorage.removeItem(REMEMBER_LOGIN_KEY);
        return;
    }
    try {
        const encoded = encodeStoredValue(JSON.stringify({ username, password }));
        localStorage.setItem(REMEMBER_LOGIN_KEY, encoded);
    } catch {
        // Ignore storage errors for optional remembered credentials
    }
}

export function clearRememberedLogin() {
    localStorage.removeItem(REMEMBER_LOGIN_KEY);
}

function cleanText(value, maxLength = 5000, multiline = false) {
    let text = String(value ?? '').trim();
    if (!multiline) {
        text = text.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ');
    } else {
        text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    }
    if (maxLength > 0 && text.length > maxLength) {
        text = text.slice(0, maxLength);
    }
    return text;
}

function validateDateYmd(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
        return null;
    }
    return raw;
}

function isValidDateInput(value) {
    const raw = String(value ?? '').trim();
    return raw === '' || validateDateYmd(raw) !== null;
}

function resolveSubtaskStartDate(rawStart, fallbackIso, tz) {
    const cleaned = validateDateYmd(rawStart);
    if (cleaned) return cleaned;
    const baseDate = fallbackIso ? new Date(fallbackIso) : new Date();
    const validDate = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate;
    return getLocalParts(validDate, safeTimezone(tz)).ymd;
}

function normalizePriority(value) {
    return normalizePriorityValue(value);
}

function priorityRank(value) {
    const p = normalizePriorityValue(value) || 'Regular';
    return PRIORITY_META[p].rank;
}

function normalizeActiveStatus(value) {
    const v = String(value ?? '').trim().toLowerCase();
    if (v === 'not started' || v === 'not_started') return 'Not Started';
    if (v === 'in progress' || v === 'in_progress') return 'In Progress';
    if (v === 'on hold' || v === 'on_hold') return 'On Hold';
    return null;
}

function isValidTimezone(tz) {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
    } catch {
        return false;
    }
}

function safeTimezone(tz) {
    return tz && isValidTimezone(tz) ? tz : 'UTC';
}

function getLocalParts(date, timeZone) {
    const tz = safeTimezone(timeZone);
    const fmt = getCachedFormatter('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    });
    const map = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
    return {
        year: map.year,
        month: map.month,
        day: map.day,
        ym: `${map.year}-${map.month}`,
        ymd: `${map.year}-${map.month}-${map.day}`,
    };
}

function formatMonthName(monthNum) {
    if (!monthNum || !/^\d{2}$/.test(monthNum)) return monthNum;
    const m = Number(monthNum);
    if (m < 1 || m > 12) return monthNum;
    const dt = new Date(Date.UTC(2026, m - 1, 15));
    return getCachedFormatter('en-US', {
        timeZone: 'UTC',
        month: 'long',
    }).format(dt);
}

function formatYearMonthLabel(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return null;
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, 15));
    return getCachedFormatter('en-US', {
        timeZone: 'UTC',
        month: 'long',
        year: 'numeric',
    }).format(dt);
}

function formatDateDisplay(ymd) {
    if (!ymd) return null;
    const valid = validateDateYmd(ymd);
    if (!valid) return ymd;
    const [y, m, d] = valid.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return getCachedFormatter('en-US', {
        timeZone: 'UTC',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    }).format(dt);
}

function formatIsoToLocal(iso, timeZone, includeTime = true) {
    if (!iso) return null;
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const tz = safeTimezone(timeZone);
    const opts = includeTime
        ? {
              timeZone: tz,
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
              hour12: true,
          }
        : {
              timeZone: tz,
              month: 'short',
              day: 'numeric',
              year: 'numeric',
          };
    return getCachedFormatter('en-US', opts).format(dt);
}

function formatIsoToLocalCsv(iso, timeZone) {
    if (!iso) return '';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    const tz = safeTimezone(timeZone);
    const fmt = getCachedFormatter('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    });
    const map = Object.fromEntries(fmt.formatToParts(dt).map((p) => [p.type, p.value]));
    const hr = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day} ${hr}:${map.minute}:${map.second}`;
}

function randomHex(bytes = 16) {
    const arr = new Uint8Array(bytes);
    if (globalThis.crypto && globalThis.crypto.getRandomValues) {
        globalThis.crypto.getRandomValues(arr);
    } else {
        for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text) {
    const bytes = new TextEncoder().encode(text);
    if (globalThis.crypto && globalThis.crypto.subtle) {
        const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Pure-JS SHA-256 fallback if WebCrypto subtle is unavailable (e.g., plain HTTP on non-localhost IP)
    const K = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const bitLen = bytes.length * 8;
    const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLen);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(paddedLen - 4, bitLen >>> 0, false);
    view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));
    const w = new Uint32Array(64);
    for (let i = 0; i < paddedLen; i += 64) {
        for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
        for (let t = 16; t < 64; t++) {
            const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
            const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
            w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
        }
        let [a, b, c, d, e, f, g, h] = H;
        for (let t = 0; t < 64; t++) {
            const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
            const ch = (e & f) ^ (~e & g);
            const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
            const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) >>> 0;
            h = g; g = f; f = e; e = (d + temp1) >>> 0;
            d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
        }
        H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
        H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

async function hashPassword(password) {
    const salt = randomHex(16);
    const digest = await sha256Hex(`${salt}:${password}`);
    return `sha256:${salt}:${digest}`;
}

async function verifyPassword(password, storedHash) {
    const parts = String(storedHash || '').split(':');
    if (parts.length !== 3 || parts[0] !== 'sha256') return false;
    const [, salt, expected] = parts;
    const actual = await sha256Hex(`${salt}:${password}`);
    return actual === expected;
}

function requireAuthUser(db) {
    const userId = getSessionUserId();
    if (!userId) {
        throw new ApiError('Authentication required. Please sign in.', 401);
    }
    const user = db.users.find((u) => u.id === userId);
    if (!user) {
        setSessionUserId(null);
        throw new ApiError('Authentication required. Please sign in.', 401);
    }
    return user;
}

function logActivity(db, taskId, userId, eventType, summary, oldValue = null, newValue = null, createdAt = null) {
    const id = db.nextIds.activity++;
    db.activities.push({
        id,
        task_id: taskId,
        user_id: userId,
        event_type: eventType,
        summary: String(summary).slice(0, 255),
        old_value: oldValue !== null && oldValue !== undefined ? String(oldValue).slice(0, 255) : null,
        new_value: newValue !== null && newValue !== undefined ? String(newValue).slice(0, 255) : null,
        created_at: createdAt || nowIso(),
    });
}

function formatSubtask(sub, tz) {
    const startDate = resolveSubtaskStartDate(sub.start_date, sub.created_at, tz);
    return {
        id: sub.id,
        task_id: sub.task_id,
        title: sub.title,
        done: Boolean(sub.done),
        start_date: startDate,
        start_date_formatted: formatDateDisplay(startDate),
        due_date: sub.due_date ?? null,
        due_date_formatted: formatDateDisplay(sub.due_date),
        note: sub.note ?? null,
        sort_order: sub.sort_order ?? sub.id,
        created_at: sub.created_at,
        created_at_formatted: formatIsoToLocal(sub.created_at, tz, true),
        updated_at: sub.updated_at,
        updated_at_formatted: formatIsoToLocal(sub.updated_at, tz, true),
        completed_at: sub.completed_at ?? null,
        completed_at_formatted: formatIsoToLocal(sub.completed_at, tz, true),
    };
}

function sortSubtasksList(list) {
    return list.sort((a, b) => (a.sort_order ?? a.id) - (b.sort_order ?? b.id) || a.id - b.id);
}

function createTaskFormatContext(db) {
    const categoryMap = new Map();
    for (const c of db.categories) {
        categoryMap.set(c.id, c.name);
    }
    const noteCountMap = new Map();
    for (const n of db.notes) {
        noteCountMap.set(n.task_id, (noteCountMap.get(n.task_id) || 0) + 1);
    }
    const subtasksByTaskId = new Map();
    for (const s of db.subtasks || []) {
        let bucket = subtasksByTaskId.get(s.task_id);
        if (!bucket) {
            bucket = [];
            subtasksByTaskId.set(s.task_id, bucket);
        }
        bucket.push(s);
    }
    for (const bucket of subtasksByTaskId.values()) {
        sortSubtasksList(bucket);
    }
    return {
        tz: safeTimezone(db.settings.app_timezone),
        categoryMap,
        noteCountMap,
        subtasksByTaskId,
    };
}

function formatTask(db, task, ctx = null) {
    const tz = ctx ? ctx.tz : safeTimezone(db.settings.app_timezone);
    const categoryName = task.category_id
        ? ctx
            ? ctx.categoryMap.get(task.category_id) || null
            : db.categories.find((c) => c.id === task.category_id)?.name || null
        : null;
    const noteCount = ctx
        ? ctx.noteCountMap.get(task.id) || 0
        : db.notes.filter((n) => n.task_id === task.id).length;
    const rawSubtasks = ctx
        ? ctx.subtasksByTaskId.get(task.id) || []
        : sortSubtasksList((db.subtasks || []).filter((s) => s.task_id === task.id));
    const subtasks = rawSubtasks.map((s) => formatSubtask(s, tz));
    const subtaskDoneCount = subtasks.reduce((acc, s) => acc + (s.done ? 1 : 0), 0);
    return {
        id: task.id,
        title: task.title,
        description: task.description || '',
        priority: normalizePriority(task.priority) || 'Regular',
        status: task.status,
        status_before_complete: task.status_before_complete || 'In Progress',
        category_id: task.category_id ?? null,
        category_name: categoryName,
        start_date: task.start_date ?? null,
        start_date_formatted: formatDateDisplay(task.start_date),
        due_date: task.due_date ?? null,
        due_date_formatted: formatDateDisplay(task.due_date),
        latest_note: task.latest_note ?? null,
        latest_note_at: task.latest_note_at ?? null,
        latest_note_formatted: formatIsoToLocal(task.latest_note_at, tz, true),
        note_count: noteCount,
        subtasks,
        subtask_count: subtasks.length,
        subtask_done_count: subtaskDoneCount,
        completed_at: task.completed_at ?? null,
        completed_at_formatted: formatIsoToLocal(task.completed_at, tz, true),
        completed_date_short: formatIsoToLocal(task.completed_at, tz, false),
        completed_ym: task.completed_ym ?? null,
        completed_month_label: formatYearMonthLabel(task.completed_ym),
        created_at: task.created_at,
        created_at_formatted: formatIsoToLocal(task.created_at, tz, true),
        updated_at: task.updated_at,
        updated_at_formatted: formatIsoToLocal(task.updated_at, tz, true),
    };
}

function seedSampleData(db, userId) {
    const catByName = new Map(db.categories.map((c) => [c.name, c.id]));
    const now = nowIso();
    const activeSamples = [
        ['Double Flaring of Service Pipe', 'Qualify double-flare tooling geometry for copper service pipes to prevent micro-cracks.', 'Highest', 'In Progress', 'Process Development', '2026-10-12', '2026-12-10', 'Waiting for samples'],
        ['New Brass Mesh sample test', 'Evaluate pressure drop and filtration efficiency on vendor batch B brass mesh.', 'Regular', 'In Progress', 'Materials', '2026-10-18', null, 'Testing'],
        ['Market Sample Service Pipe Flaring & Flare Plug benchmarking', 'Measure dimensional tolerances and torque retention against market benchmark units.', 'Regular', 'In Progress', 'RnI', '2026-10-20', null, null],
        ['MFC Coating Capacity', 'Expand booth rack throughput to support daily production target.', 'Low', 'Not Started', 'Cost Savings', null, null, 'Trolly making ongoing'],
        ['Tube Bending limitation solve', 'Resolve minimum bend radius ovality issue on 3/8 inch line.', 'High', 'Not Started', 'Process Development', null, '2026-12-18', null],
        ['Room making for MFC Coating Booth', 'Civil partition, exhaust ducting, and safety clearance preparation.', 'High', 'Not Started', 'Project', null, null, null],
        ['Discharge Tube Sensor Clamp development', 'Develop stainless clamp bracket for repeatable sensor contact.', 'High', 'In Progress', 'Materials', '2026-11-02', '2026-12-05', 'Mail given to sourcing team'],
        ['Chemical Treatment of MPE Tubes', 'Passivation trial to improve corrosion resistance in salt-spray test.', 'Highest', 'In Progress', 'RnI', '2026-10-25', '2026-12-08', 'Waiting for decision from CBO Sir; Need to test more'],
        ['Discharge Tube Leak solution', 'Root-cause investigation on brazed joint pinhole leakage.', 'Low', 'Not Started', 'Tools & Jigs', '2026-10-06', null, 'Need to do microscopic analysis'],
    ];

    let inserted = 0;
    const existingTitles = new Set(db.tasks.filter((t) => t.user_id === userId).map((t) => t.title.toLowerCase()));

    for (const [title, description, priority, status, catName, startDate, dueDate, note] of activeSamples) {
        if (existingTitles.has(title.toLowerCase())) continue;
        const taskId = db.nextIds.task++;
        db.tasks.push({
            id: taskId,
            user_id: userId,
            title,
            description,
            priority,
            status,
            status_before_complete: status,
            category_id: catByName.get(catName) ?? null,
            start_date: startDate,
            due_date: dueDate,
            latest_note: note,
            latest_note_at: note ? now : null,
            completed_at: null,
            completed_ym: null,
            created_at: now,
            updated_at: now,
        });
        logActivity(db, taskId, userId, 'created', `Task created (${priority}, ${status})`, null, status, now);
        if (note) {
            db.notes.push({ id: db.nextIds.note++, task_id: taskId, user_id: userId, content: note, created_at: now });
            logActivity(db, taskId, userId, 'note_added', 'Added initial progress note', null, note.slice(0, 140), now);
        }
        if (title === 'MFC Coating Capacity') {
            createSubtaskRecord(db, taskId, userId, { title: 'Fabricate 2nd rack trolley', done: true }, 1, now, false);
            createSubtaskRecord(db, taskId, userId, { title: 'Trial run with double-tier fixture', done: false, note: 'Check oven cure uniformity' }, 2, now, false);
        } else if (title === 'Room making for MFC Coating Booth') {
            createSubtaskRecord(db, taskId, userId, { title: 'Finalize floor layout & safety clearance', done: true }, 1, now, false);
            createSubtaskRecord(db, taskId, userId, { title: 'Install exhaust ducting & damper', done: false, due_date: '2026-12-22' }, 2, now, false);
            createSubtaskRecord(db, taskId, userId, { title: 'Electrical & lighting fit-out', done: false }, 3, now, false);
        }
        inserted++;
    }

    const completedSamples = [
        ['Brazing Flux Residue Wash Protocol', 'Standardized post-braze ultrasonic wash cycle.', 'Highest', 'Process Development', '2026-10-04', 'SOP approved and deployed to line 2.', '2026-11-18T09:30:00.000Z', '2026-11', '2026-10-04T04:00:00.000Z'],
        ['Suction Header Gauge Calibration', 'Annual calibration check across 6 assembly stations.', 'Regular', 'Tools & Jigs', '2026-11-01', 'All 6 gauges certified within +-0.5%.', '2026-11-10T11:00:00.000Z', '2026-11', '2026-11-01T05:00:00.000Z'],
        ['Evaporator Coil Fin Spacing Audit', 'Audited supplier batch #44 fin pitch consistency.', 'High', 'Materials', '2026-09-14', 'Corrective action verified on 3 consecutive lots.', '2026-10-24T08:15:00.000Z', '2026-10', '2026-09-14T04:00:00.000Z'],
        ['Nitrogen Purge Regulator Upgrade', 'Installed dual-stage regulators for brazing manifold.', 'High', 'Cost Savings', '2026-08-19', 'Zero pressure drift observed during full shift.', '2026-09-21T10:45:00.000Z', '2026-09', '2026-08-19T04:00:00.000Z'],
        ['Copper Pipe Degreasing Tank Heater Replacement', 'Replaced 3kW immersion element and thermostat.', 'Low', 'Others', '2026-07-08', 'Tank reaches 65C in 22 minutes.', '2026-07-28T06:20:00.000Z', '2026-07', '2026-07-08T04:00:00.000Z'],
    ];

    for (const [title, description, priority, catName, startDate, note, completedAt, completedYm, createdAt] of completedSamples) {
        if (existingTitles.has(title.toLowerCase())) continue;
        const taskId = db.nextIds.task++;
        db.tasks.push({
            id: taskId,
            user_id: userId,
            title,
            description,
            priority,
            status: 'Completed',
            status_before_complete: 'In Progress',
            category_id: catByName.get(catName) ?? null,
            start_date: startDate,
            due_date: null,
            latest_note: note,
            latest_note_at: completedAt,
            completed_at: completedAt,
            completed_ym: completedYm,
            created_at: createdAt,
            updated_at: completedAt,
        });
        logActivity(db, taskId, userId, 'created', `Task created (${priority}, In Progress)`, null, 'In Progress', createdAt);
        db.notes.push({ id: db.nextIds.note++, task_id: taskId, user_id: userId, content: note, created_at: completedAt });
        logActivity(db, taskId, userId, 'completed', `Marked completed and archived to ${formatYearMonthLabel(completedYm)}`, 'In Progress', 'Completed', completedAt);
        inserted++;
    }

    return inserted;
}

function compareTasks(a, b, sort, dir, isArchive = false) {
    const asc = dir === 'asc' ? 1 : -1;
    const statusOrder = { 'In Progress': 1, 'Not Started': 2, 'On Hold': 3, Completed: 4 };
    const prioRank = priorityRank;

    if (sort === 'start_date') {
        const aNull = !a.start_date;
        const bNull = !b.start_date;
        if (aNull !== bNull) return aNull ? 1 : -1;
        if (a.start_date !== b.start_date) {
            return (a.start_date || '').localeCompare(b.start_date || '') * asc;
        }
        return isArchive
            ? (b.completed_at || '').localeCompare(a.completed_at || '')
            : b.id - a.id;
    }

    if (sort === 'updated_at') {
        if (a.updated_at !== b.updated_at) return a.updated_at.localeCompare(b.updated_at) * asc;
        return (a.id - b.id) * asc;
    }

    if (sort === 'title') {
        const cmp = a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
        if (cmp !== 0) return cmp * asc;
        return (a.id - b.id) * asc;
    }

    if (sort === 'completed_at') {
        const cmp = (a.completed_at || '').localeCompare(b.completed_at || '');
        if (cmp !== 0) return cmp * asc;
        return (a.id - b.id) * asc;
    }

    if (sort === 'created_at') {
        const cmp = (a.created_at || '').localeCompare(b.created_at || '');
        if (cmp !== 0) return cmp * asc;
        return (a.id - b.id) * asc;
    }

    // Default: status (In Progress -> Not Started -> On Hold) then priority (Highest -> High -> Regular -> Low)
    if (!isArchive) {
        const sCmp = (statusOrder[a.status] || 9) - (statusOrder[b.status] || 9);
        if (sCmp !== 0) return sCmp;
    }

    const pCmp = (prioRank(a.priority) - prioRank(b.priority)) * asc;
    if (pCmp !== 0) return pCmp;
    if (isArchive) {
        const cCmp = (b.completed_at || '').localeCompare(a.completed_at || '');
        if (cCmp !== 0) return cCmp;
    } else {
        const uCmp = b.updated_at.localeCompare(a.updated_at);
        if (uCmp !== 0) return uCmp;
    }
    return b.id - a.id;
}

function filterTasks(db, userId, { scope = 'active', year = '', month = '', priority = '', status = '', excludeStatus = '', category = '', search = '' }) {
    const q = cleanText(search, 150).toLowerCase();
    const normP = priority ? normalizePriority(priority) : null;
    const normS = status ? (status === 'Completed' ? 'Completed' : normalizeActiveStatus(status)) : null;
    const normExcludeS = excludeStatus
        ? excludeStatus === 'Completed'
            ? 'Completed'
            : normalizeActiveStatus(excludeStatus)
        : null;

    let noteMatchedTaskIds = null;
    let subtaskMatchedTaskIds = null;
    if (q) {
        noteMatchedTaskIds = new Set();
        for (const n of db.notes) {
            if (n.content && n.content.toLowerCase().includes(q)) {
                noteMatchedTaskIds.add(n.task_id);
            }
        }
        subtaskMatchedTaskIds = new Set();
        for (const s of db.subtasks || []) {
            if (
                (s.title && s.title.toLowerCase().includes(q)) ||
                (s.note && s.note.toLowerCase().includes(q))
            ) {
                subtaskMatchedTaskIds.add(s.task_id);
            }
        }
    }

    return db.tasks.filter((t) => {
        if (t.user_id !== userId) return false;
        if (scope === 'active' && t.status === 'Completed') return false;
        if (scope === 'completed' && t.status !== 'Completed') return false;
        if (month && month !== 'all' && /^\d{4}-\d{2}$/.test(month)) {
            if (t.completed_ym !== month) return false;
        } else {
            if (year && year !== 'all' && /^\d{4}$/.test(year)) {
                if (!t.completed_ym || t.completed_ym.slice(0, 4) !== year) return false;
            }
            if (month && month !== 'all' && /^\d{2}$/.test(month)) {
                if (!t.completed_ym || t.completed_ym.slice(5, 7) !== month) return false;
            }
        }
        if (normP && t.priority !== normP) return false;
        if (normS && t.status !== normS) return false;
        if (normExcludeS && t.status === normExcludeS) return false;
        if (category) {
            if (category === 'uncategorized') {
                if (t.category_id !== null && t.category_id !== undefined) return false;
            } else if (/^\d+$/.test(String(category))) {
                if (Number(t.category_id) !== Number(category)) return false;
            }
        }
        if (q) {
            const hitMain =
                t.title.toLowerCase().includes(q) ||
                (t.description || '').toLowerCase().includes(q) ||
                (t.latest_note || '').toLowerCase().includes(q);
            if (!hitMain && !noteMatchedTaskIds.has(t.id) && !subtaskMatchedTaskIds.has(t.id)) {
                return false;
            }
        }
        return true;
    });
}

// --- RFC-4180 CSV Parsing & Export ---

function parseCsvRows(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (inQuotes) {
            if (ch === '"') {
                if (clean[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field);
            field = '';
        } else if (ch === '\r') {
            if (clean[i + 1] === '\n') i++;
            row.push(field);
            if (row.some((c) => c.trim() !== '')) rows.push(row);
            row = [];
            field = '';
        } else if (ch === '\n') {
            row.push(field);
            if (row.some((c) => c.trim() !== '')) rows.push(row);
            row = [];
            field = '';
        } else {
            field += ch;
        }
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field);
        if (row.some((c) => c.trim() !== '')) rows.push(row);
    }
    return rows;
}

function detectColumnMap(headers) {
    const aliases = {
        title: ['taskname', 'task', 'title', 'name', 'project', 'projectname'],
        priority: ['rank', 'priority', 'prio'],
        status: ['status', 'state', 'stage'],
        start_date: ['startdate', 'start', 'started'],
        note: ['notesupdates', 'notesupdate', 'notes', 'note', 'updates', 'update', 'remarks', 'comments'],
        category: ['category', 'area', 'department', 'group'],
        due_date: ['duedate', 'due', 'deadline', 'targetdate'],
        completed_date: ['completeddate', 'completedat', 'completiondate', 'donedate'],
        description: ['description', 'details', 'detail'],
    };

    const map = {};
    headers.forEach((rawHeader, idx) => {
        const norm = String(rawHeader ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
        if (!norm) return;
        for (const [field, candidates] of Object.entries(aliases)) {
            if (map[field] === undefined && candidates.includes(norm)) {
                map[field] = idx;
                break;
            }
        }
    });
    return map;
}

function parseFlexibleDate(raw, preferredFormat = 'm/d/Y') {
    const val = String(raw ?? '').trim();
    if (!val) return null;
    const lower = val.toLowerCase();
    if (['m/d/yyyy', 'mm/dd/yyyy', 'dd/mm/yyyy', 'yyyy-mm-dd', 'date', '-', 'n/a', 'na', 'tbd'].includes(lower)) {
        return null;
    }

    const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s.*)?$/.exec(val);
    if (isoMatch) {
        const candidate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
        return validateDateYmd(candidate);
    }

    const slashMatch = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/.exec(val);
    if (slashMatch) {
        const a = Number(slashMatch[1]);
        const b = Number(slashMatch[2]);
        let y = Number(slashMatch[3]);
        if (y < 100) y += 2000;

        let month = preferredFormat === 'd/m/Y' ? b : a;
        let day = preferredFormat === 'd/m/Y' ? a : b;
        if (month > 12 && day <= 12) {
            [month, day] = [day, month];
        }
        const candidate = `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        return validateDateYmd(candidate);
    }

    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        return validateDateYmd(`${y}-${m}-${d}`);
    }
    return null;
}

function cleanImportNote(raw) {
    const val = cleanText(raw, 5000, true);
    const lower = val.toLowerCase();
    if (['notes/updates', 'notes / updates', 'notes', 'updates', 'm/d/yyyy'].includes(lower)) {
        return '';
    }
    return val;
}

function csvSafeCell(value) {
    const str = String(value ?? '');
    if (!str) return '';
    const first = str[0];
    if (['=', '+', '@', '\t', '\r'].includes(first)) return `'${str}`;
    if (first === '-' && Number.isNaN(Number(str))) return `'${str}`;
    return str;
}

function csvEncodeCell(value) {
    const s = String(value ?? '');
    if (/[",\r\n]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
}

export function getBootstrapState() {
    const db = loadDb();
    const needsSetup = db.users.length === 0;
    const sessionUid = getSessionUserId();
    const user = !needsSetup && sessionUid ? db.users.find((u) => u.id === sessionUid) || null : null;

    return {
        basePath: '',
        csrfToken: 'local-static-token',
        needsSetup,
        authenticated: user !== null,
        user: user
            ? {
                  id: user.id,
                  username: user.username,
                  display_name: user.display_name,
              }
            : null,
        settings: { ...db.settings },
    };
}

export function buildCsvExportData(scope = 'all', month = '', year = '') {
    const db = loadDb();
    const user = requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);

    const isOnHoldScope = scope === 'on_hold';
    const rows = filterTasks(db, user.id, {
        scope: isOnHoldScope ? 'active' : scope === 'active' || scope === 'completed' ? scope : 'all',
        status: isOnHoldScope ? 'On Hold' : '',
        year: scope === 'completed' ? year : '',
        month: scope === 'completed' ? month : '',
    }).sort((a, b) => {
        const ac = a.status === 'Completed' ? 1 : 0;
        const bc = b.status === 'Completed' ? 1 : 0;
        if (ac !== bc) return ac - bc;
        const pDiff = priorityRank(a.priority) - priorityRank(b.priority);
        if (pDiff !== 0) return pDiff;
        return b.updated_at.localeCompare(a.updated_at);
    });

    const catMap = new Map(db.categories.map((c) => [c.id, c.name]));
    const subtasksByTask = new Map();
    for (const s of db.subtasks || []) {
        let bucket = subtasksByTask.get(s.task_id);
        if (!bucket) {
            bucket = [];
            subtasksByTask.set(s.task_id, bucket);
        }
        bucket.push(s);
    }
    for (const bucket of subtasksByTask.values()) {
        sortSubtasksList(bucket);
    }

    const headers = [
        'Task Name',
        'Rank',
        'Status',
        'Start date',
        'Notes/Updates',
        'Category',
        'Due Date',
        'Completed Date',
        'Created At',
        'Last Updated',
        'Subtasks',
    ];

    const lines = [headers.map(csvEncodeCell).join(',')];
    for (const r of rows) {
        const subs = subtasksByTask.get(r.id) || [];
        const doneCount = subs.reduce((acc, s) => acc + (s.done ? 1 : 0), 0);
        const subtaskSummary =
            subs.length > 0
                ? `${doneCount}/${subs.length}: ${subs
                      .map((s) => `${s.done ? '[x]' : '[ ]'} ${s.title}${s.due_date ? ` (Due ${s.due_date})` : ''}`)
                      .join('; ')}`
                : '';
        const line = [
            csvSafeCell(r.title),
            r.priority,
            r.status,
            r.start_date || '',
            csvSafeCell(r.latest_note || ''),
            csvSafeCell(catMap.get(r.category_id) || ''),
            r.due_date || '',
            r.completed_at ? formatIsoToLocalCsv(r.completed_at, tz) : '',
            formatIsoToLocalCsv(r.created_at, tz),
            formatIsoToLocalCsv(r.updated_at, tz),
            csvSafeCell(subtaskSummary),
        ];
        lines.push(line.map(csvEncodeCell).join(','));
    }

    const dateSuffix = getLocalParts(new Date(), tz).ymd;
    const safeScope = String(scope).replace(/[^a-z0-9_-]/gi, '') || 'tasks';
    return {
        filename: `process-tasks-${safeScope}-${dateSuffix}.csv`,
        content: `\uFEFF${lines.join('\r\n')}`,
    };
}

export function exportWorkspaceBackupJson() {
    const db = loadDb();
    requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);
    const dateSuffix = getLocalParts(new Date(), tz).ymd;
    return {
        filename: `process-task-list-backup-${dateSuffix}.json`,
        content: JSON.stringify(db, null, 2),
    };
}

export function importWorkspaceBackupJson(jsonText) {
    let parsed;
    try {
        parsed = JSON.parse(jsonText);
    } catch {
        throw new ApiError('Invalid JSON backup file.', 422);
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.users)) {
        throw new ApiError('This file does not appear to be a valid Process Task List backup.', 422);
    }
    parsed.nextIds = {
        user: 2,
        category: 1,
        task: 1,
        subtask: 1,
        note: 1,
        activity: 1,
        ...(parsed.nextIds || {}),
    };
    parsed.settings = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) };
    parsed.categories = Array.isArray(parsed.categories) ? parsed.categories : [];
    parsed.subtasks = Array.isArray(parsed.subtasks) ? parsed.subtasks : [];
    const maxSubtaskId = parsed.subtasks.reduce((max, s) => Math.max(max, Number(s?.id) || 0), 0);
    if (parsed.nextIds.subtask <= maxSubtaskId) {
        parsed.nextIds.subtask = maxSubtaskId + 1;
    }
    parsed.notes = Array.isArray(parsed.notes) ? parsed.notes : [];
    parsed.activities = Array.isArray(parsed.activities) ? parsed.activities : [];
    migrateCategoriesIfNeeded(parsed);
    for (const t of parsed.tasks) {
        t.priority = normalizePriority(t.priority) || 'Regular';
    }
    saveDb(parsed);
    const firstUser = parsed.users[0];
    if (firstUser) {
        setSessionUserId(firstUser.id);
    } else {
        setSessionUserId(null);
    }
    return { ok: true, message: 'Workspace backup restored successfully.' };
}

export function resetLocalWorkspace() {
    invalidateDbCache();
    localStorage.removeItem(DB_STORAGE_KEY);
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(REMEMBER_LOGIN_KEY);
    return { ok: true };
}

// --- Route Handlers ---

async function handleAuth(action, method, body) {
    const db = loadDb();

    if (action === 'status' && method === 'GET') {
        const needsSetup = db.users.length === 0;
        const sessionUid = getSessionUserId();
        const user = !needsSetup && sessionUid ? db.users.find((u) => u.id === sessionUid) || null : null;
        return {
            ok: true,
            authenticated: user !== null,
            needs_setup: needsSetup,
            user: user ? { id: user.id, username: user.username, display_name: user.display_name } : null,
        };
    }

    if (action === 'setup') {
        if (db.users.length > 0) {
            throw new ApiError('Initial setup has already been completed. Please sign in.', 403);
        }
        const username = cleanText(body.username, 60);
        let displayName = cleanText(body.display_name, 100);
        const password = String(body.password ?? '');
        const confirmPassword = String(body.confirm_password ?? '');
        const appTitle = cleanText(body.app_title ?? 'My Process Task List', 120) || 'My Process Task List';
        const timezone = isValidTimezone(String(body.timezone ?? '').trim())
            ? String(body.timezone).trim()
            : 'Asia/Dhaka';

        if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
            throw new ApiError('Username must be 3 to 40 characters (letters, numbers, dot, underscore, hyphen).', 422);
        }
        if (!displayName) displayName = username;
        if (password.length < 8) {
            throw new ApiError('Password must be at least 8 characters long.', 422);
        }
        if (password !== confirmPassword) {
            throw new ApiError('Passwords do not match.', 422);
        }

        const now = nowIso();
        const userId = db.nextIds.user++;
        db.users.push({
            id: userId,
            username,
            display_name: displayName,
            password_hash: await hashPassword(password),
            created_at: now,
            last_login_at: now,
        });
        db.settings.app_title = appTitle;
        db.settings.app_timezone = timezone;

        if (body.load_sample) {
            seedSampleData(db, userId);
        }

        saveDb(db);
        setSessionUserId(userId);
        return {
            ok: true,
            message: 'Account created and signed in.',
            user: { id: userId, username, display_name: displayName },
        };
    }

    if (action === 'login') {
        const username = cleanText(body.username, 60);
        const password = String(body.password ?? '');
        if (!username || !password) {
            throw new ApiError('Username and password are required.', 422);
        }
        const q = username.toLowerCase();
        const user = db.users.find(
            (u) => u.username.toLowerCase() === q || u.display_name.toLowerCase() === q
        );
        if (!user || !(await verifyPassword(password, user.password_hash))) {
            throw new ApiError('Invalid username or password.', 401);
        }
        user.last_login_at = nowIso();
        saveDb(db);
        setSessionUserId(user.id);
        if (body.remember_password) {
            setRememberedLogin(user.username, password);
        } else {
            clearRememberedLogin();
        }
        return {
            ok: true,
            message: 'Signed in successfully.',
            user: { id: user.id, username: user.username, display_name: user.display_name },
        };
    }

    if (action === 'logout') {
        setSessionUserId(null);
        return { ok: true, message: 'Signed out.' };
    }

    if (action === 'change_password') {
        const user = requireAuthUser(db);
        const currentPassword = String(body.current_password ?? '');
        const newPassword = String(body.new_password ?? '');
        const confirmPassword = String(body.confirm_password ?? '');
        if (!currentPassword || !newPassword) {
            throw new ApiError('Current and new password are required.', 422);
        }
        if (newPassword.length < 8) {
            throw new ApiError('New password must be at least 8 characters long.', 422);
        }
        if (newPassword !== confirmPassword) {
            throw new ApiError('New password and confirmation do not match.', 422);
        }
        if (!(await verifyPassword(currentPassword, user.password_hash))) {
            throw new ApiError('Current password is incorrect.', 403);
        }
        user.password_hash = await hashPassword(newPassword);
        saveDb(db);
        if (getRememberedLogin()) {
            setRememberedLogin(user.username, newPassword);
        }
        return { ok: true, message: 'Password updated successfully.' };
    }

    throw new ApiError('Unknown auth action.', 400);
}

function computeUserTaskMetrics(db, userId, tz, localNow) {
    let totalCreated = 0;
    let totalActive = 0;
    let highestActive = 0;
    let highActive = 0;
    let regularActive = 0;
    let lowActive = 0;
    let inProgress = 0;
    let notStarted = 0;
    let onHold = 0;
    let completedThisMonth = 0;
    let totalCompleted = 0;

    const catMap = new Map(db.categories.map((c) => [c.id, c.name]));
    const catCounts = new Map();
    const dbMonthMap = new Map();
    const completed = [];
    const userTaskById = new Map();

    for (const t of db.tasks) {
        if (t.user_id !== userId) continue;
        userTaskById.set(t.id, t);
        totalCreated++;
        if (t.status === 'Completed') {
            totalCompleted++;
            completed.push(t);
            if (t.completed_ym === localNow.ym) completedThisMonth++;
            if (t.completed_ym) {
                dbMonthMap.set(t.completed_ym, (dbMonthMap.get(t.completed_ym) || 0) + 1);
            }
        } else if (t.status === 'On Hold') {
            onHold++;
        } else {
            totalActive++;
            if (t.priority === 'Highest') highestActive++;
            else if (t.priority === 'High') highActive++;
            else if (t.priority === 'Regular') regularActive++;
            else if (t.priority === 'Low') lowActive++;

            if (t.status === 'In Progress') inProgress++;
            else if (t.status === 'Not Started') notStarted++;

            const catName = (t.category_id && catMap.get(t.category_id)) || 'Uncategorized';
            catCounts.set(catName, (catCounts.get(catName) || 0) + 1);
        }
    }

    // Sub-tasks count toward total ongoing/active and completed dashboard metrics
    for (const s of db.subtasks || []) {
        if (s.user_id !== userId) continue;
        const parent = userTaskById.get(s.task_id);
        if (!parent) continue;
        totalCreated++;
        if (s.done) {
            totalCompleted++;
            const subYm = s.completed_at
                ? getLocalParts(new Date(s.completed_at), tz).ym
                : parent.completed_ym || null;
            if (subYm === localNow.ym) completedThisMonth++;
            if (subYm) {
                dbMonthMap.set(subYm, (dbMonthMap.get(subYm) || 0) + 1);
            }
        } else if (parent.status !== 'Completed' && parent.status !== 'On Hold') {
            totalActive++;
        }
    }

    return {
        totalCreated,
        totalActive,
        highestActive,
        highActive,
        regularActive,
        lowActive,
        inProgress,
        notStarted,
        onHold,
        completedThisMonth,
        totalCompleted,
        catCounts,
        dbMonthMap,
        completed,
    };
}

function handleDashboard() {
    const db = loadDb();
    const user = requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);
    const localNow = getLocalParts(new Date(), tz);
    const m = computeUserTaskMetrics(db, user.id, tz, localNow);

    const categories = [...db.categories]
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
        .map((c) => ({ id: c.id, name: c.name, sort_order: c.sort_order }));

    return {
        ok: true,
        kpis: {
            total_active: m.totalActive,
            highest_active: m.highestActive,
            high_active: m.highActive,
            regular_active: m.regularActive,
            low_active: m.lowActive,
            in_progress: m.inProgress,
            not_started: m.notStarted,
            on_hold: m.onHold,
            completed_this_month: m.completedThisMonth,
            total_completed: m.totalCompleted,
            total_created: m.totalCreated,
            current_ym: localNow.ym,
            current_month_label: formatYearMonthLabel(localNow.ym),
        },
        categories,
        settings: { ...db.settings },
    };
}

function handleTasks(method, params, body) {
    const db = loadDb();
    const user = requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);
    const action = String(params.action ?? '');

    if (method === 'GET') {
        if (params.id !== undefined && params.id !== '') {
            const taskId = Number(params.id);
            if (!Number.isInteger(taskId) || taskId <= 0) {
                throw new ApiError('Invalid task ID.', 422);
            }
            const row = db.tasks.find((t) => t.id === taskId && t.user_id === user.id);
            if (!row) {
                throw new ApiError('Task not found.', 404);
            }

            const notes = db.notes
                .filter((n) => n.task_id === taskId && n.user_id === user.id)
                .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
                .map((n) => ({
                    id: n.id,
                    content: n.content,
                    created_at: n.created_at,
                    created_at_formatted: formatIsoToLocal(n.created_at, tz, true),
                }));

            const activities = db.activities
                .filter((a) => a.task_id === taskId && a.user_id === user.id)
                .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
                .map((a) => ({
                    id: a.id,
                    event_type: a.event_type,
                    summary: a.summary,
                    old_value: a.old_value,
                    new_value: a.new_value,
                    created_at: a.created_at,
                    created_at_formatted: formatIsoToLocal(a.created_at, tz, true),
                }));

            return {
                ok: true,
                task: formatTask(db, row),
                notes,
                activities,
            };
        }

        const scope = String(params.scope ?? 'active');
        const sort = String(params.sort ?? (scope === 'completed' ? 'completed_at' : 'priority'));
        const dir = String(params.dir ?? 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';

        const filtered = filterTasks(db, user.id, {
            scope,
            month: params.month || '',
            priority: params.priority || '',
            status: params.status || '',
            excludeStatus: params.exclude_status || '',
            category: params.category || '',
            search: params.search || '',
        }).sort((a, b) => compareTasks(a, b, sort, dir, scope === 'completed'));

        const ctx = createTaskFormatContext(db);
        return {
            ok: true,
            tasks: filtered.map((t) => formatTask(db, t, ctx)),
            count: filtered.length,
        };
    }

    if (method === 'POST' && action === 'complete') {
        const taskId = Number(body.id ?? params.id);
        if (!Number.isInteger(taskId) || taskId <= 0) {
            throw new ApiError('Valid task ID is required.', 422);
        }
        const existing = db.tasks.find((t) => t.id === taskId && t.user_id === user.id);
        if (!existing) throw new ApiError('Task not found.', 404);
        if (existing.status === 'Completed') throw new ApiError('Task is already completed.', 409);

        const now = nowIso();
        const localNow = getLocalParts(new Date(), tz);
        const prevStatus = ['Not Started', 'In Progress', 'On Hold'].includes(existing.status)
            ? existing.status
            : 'In Progress';

        existing.status = 'Completed';
        existing.status_before_complete = prevStatus;
        existing.completed_at = now;
        existing.completed_ym = localNow.ym;
        existing.updated_at = now;

        const monthLabel = formatYearMonthLabel(localNow.ym);
        logActivity(db, taskId, user.id, 'completed', `Marked completed and archived to ${monthLabel}`, prevStatus, 'Completed', now);
        saveDb(db);

        return {
            ok: true,
            message: `Task completed and archived to ${monthLabel}.`,
            task: formatTask(db, existing),
        };
    }

    if (method === 'POST' && action === 'reopen') {
        const taskId = Number(body.id ?? params.id);
        if (!Number.isInteger(taskId) || taskId <= 0) {
            throw new ApiError('Valid task ID is required.', 422);
        }
        const rawReqStatus = String(body.status ?? '').trim();
        const reqStatus = rawReqStatus ? normalizeActiveStatus(rawReqStatus) : null;
        if (rawReqStatus && !reqStatus) {
            throw new ApiError('Invalid active status selected for reopening.', 422);
        }

        const existing = db.tasks.find((t) => t.id === taskId && t.user_id === user.id);
        if (!existing) throw new ApiError('Task not found.', 404);
        if (existing.status !== 'Completed') throw new ApiError('Only completed tasks can be reopened.', 409);

        const restoreStatus =
            reqStatus ||
            (['Not Started', 'In Progress', 'On Hold'].includes(existing.status_before_complete)
                ? existing.status_before_complete
                : 'In Progress');

        const now = nowIso();
        const prevMonthLabel = formatYearMonthLabel(existing.completed_ym) || 'History';
        existing.status = restoreStatus;
        existing.completed_at = null;
        existing.completed_ym = null;
        existing.updated_at = now;

        logActivity(db, taskId, user.id, 'reopened', `Reopened from ${prevMonthLabel} archive`, 'Completed', restoreStatus, now);
        saveDb(db);

        return {
            ok: true,
            message: 'Task reopened and returned to Active Tasks.',
            task: formatTask(db, existing),
        };
    }

    if (method === 'POST') {
        const title = cleanText(body.title, 255);
        if (!title) throw new ApiError('Task Name is required.', 422);

        const priority = normalizePriority(body.priority ?? 'Regular');
        if (!priority) throw new ApiError('Priority must be Highest, High, Regular, or Low.', 422);

        const status = normalizeActiveStatus(body.status ?? 'Not Started');
        if (!status) throw new ApiError('Status must be Not Started, In Progress, or On Hold.', 422);

        const rawStart = String(body.start_date ?? '');
        const rawDue = String(body.due_date ?? '');
        if (!isValidDateInput(rawStart)) throw new ApiError('Start date must be a valid YYYY-MM-DD date.', 422);
        if (!isValidDateInput(rawDue)) throw new ApiError('Due date must be a valid YYYY-MM-DD date.', 422);

        let categoryId = null;
        if (body.category_id !== null && body.category_id !== undefined && body.category_id !== '' && Number(body.category_id) > 0) {
            const cat = db.categories.find((c) => c.id === Number(body.category_id));
            if (!cat) throw new ApiError('Selected category does not exist.', 422);
            categoryId = cat.id;
        }

        const description = cleanText(body.description, 5000, true);
        const initialNote = cleanText(body.initial_note, 5000, true);
        const subtaskInputs = Array.isArray(body.subtasks) ? validateSubtaskDrafts(body.subtasks) : [];
        const now = nowIso();
        const taskId = db.nextIds.task++;

        const newTask = {
            id: taskId,
            user_id: user.id,
            title,
            description: description || null,
            priority,
            status,
            status_before_complete: status,
            category_id: categoryId,
            start_date: validateDateYmd(rawStart),
            due_date: validateDateYmd(rawDue),
            latest_note: initialNote || null,
            latest_note_at: initialNote ? now : null,
            completed_at: null,
            completed_ym: null,
            created_at: now,
            updated_at: now,
        };
        db.tasks.push(newTask);

        logActivity(db, taskId, user.id, 'created', `Task created (${priority}, ${status})`, null, status, now);
        if (initialNote) {
            db.notes.push({ id: db.nextIds.note++, task_id: taskId, user_id: user.id, content: initialNote, created_at: now });
            logActivity(db, taskId, user.id, 'note_added', 'Added initial progress note', null, initialNote.slice(0, 140), now);
        }
        subtaskInputs.forEach((subInput, idx) => {
            createSubtaskRecord(db, taskId, user.id, subInput, idx + 1, now, true);
        });
        saveDb(db);

        return {
            ok: true,
            message: 'Task created successfully.',
            task: formatTask(db, newTask),
        };
    }

    if (method === 'PUT' || method === 'PATCH') {
        const taskId = Number(body.id ?? params.id);
        if (!Number.isInteger(taskId) || taskId <= 0) {
            throw new ApiError('Valid task ID is required.', 422);
        }
        const existing = db.tasks.find((t) => t.id === taskId && t.user_id === user.id);
        if (!existing) throw new ApiError('Task not found.', 404);

        const title = 'title' in body ? cleanText(body.title, 255) : existing.title;
        if (!title) throw new ApiError('Task Name cannot be empty.', 422);

        const priority = 'priority' in body ? normalizePriority(body.priority) : existing.priority;
        if (!priority) throw new ApiError('Priority must be Highest, High, Regular, or Low.', 422);

        let newStatus = existing.status;
        if ('status' in body) {
            const reqStatusStr = String(body.status ?? '').trim();
            if (reqStatusStr.toLowerCase() === 'completed') {
                throw new ApiError('Use the Mark as Done action to complete a task.', 422);
            }
            if (existing.status === 'Completed') {
                throw new ApiError('Reopen this task before changing its active status.', 409);
            }
            const normS = normalizeActiveStatus(reqStatusStr);
            if (!normS) throw new ApiError('Status must be Not Started, In Progress, or On Hold.', 422);
            newStatus = normS;
        }

        let startDate = existing.start_date;
        if ('start_date' in body) {
            const rawStart = String(body.start_date ?? '');
            if (!isValidDateInput(rawStart)) throw new ApiError('Start date must be a valid YYYY-MM-DD date.', 422);
            startDate = validateDateYmd(rawStart);
        }

        let dueDate = existing.due_date;
        if ('due_date' in body) {
            const rawDue = String(body.due_date ?? '');
            if (!isValidDateInput(rawDue)) throw new ApiError('Due date must be a valid YYYY-MM-DD date.', 422);
            dueDate = validateDateYmd(rawDue);
        }

        let categoryId = existing.category_id;
        if ('category_id' in body) {
            const rawCat = body.category_id;
            if (rawCat === null || rawCat === '' || Number(rawCat) <= 0) {
                categoryId = null;
            } else {
                const cat = db.categories.find((c) => c.id === Number(rawCat));
                if (!cat) throw new ApiError('Selected category does not exist.', 422);
                categoryId = cat.id;
            }
        }

        const description = 'description' in body ? cleanText(body.description, 5000, true) : (existing.description || '');
        const subtaskDrafts = Array.isArray(body.subtasks) ? validateSubtaskDrafts(body.subtasks) : null;
        const now = nowIso();

        const oldStatus = existing.status;
        const oldPriority = existing.priority;
        const oldTitle = existing.title;
        const oldStart = existing.start_date;
        const oldDue = existing.due_date;
        const oldCat = existing.category_id;
        const oldDesc = String(existing.description || '').trim();

        existing.title = title;
        existing.description = description || null;
        existing.priority = priority;
        existing.status = newStatus;
        existing.status_before_complete = newStatus !== 'Completed' ? newStatus : existing.status_before_complete;
        existing.category_id = categoryId;
        existing.start_date = startDate;
        existing.due_date = dueDate;
        existing.updated_at = now;

        if (oldStatus !== newStatus) {
            logActivity(db, taskId, user.id, 'status_changed', `Status changed from ${oldStatus} to ${newStatus}`, oldStatus, newStatus, now);
        }
        if (oldPriority !== priority) {
            logActivity(db, taskId, user.id, 'priority_changed', `Priority changed from ${oldPriority} to ${priority}`, oldPriority, priority, now);
        }

        const otherChanges = [];
        if (oldTitle !== title) otherChanges.push('Task Name');
        if ((oldStart || null) !== startDate) otherChanges.push('Start Date');
        if ((oldDue || null) !== dueDate) otherChanges.push('Due Date');
        if ((oldCat ?? null) !== categoryId) otherChanges.push('Category');
        if (oldDesc !== description) otherChanges.push('Description');
        if (otherChanges.length > 0) {
            logActivity(db, taskId, user.id, 'updated', `Updated ${otherChanges.join(', ')}`, null, null, now);
        }

        if (subtaskDrafts !== null) {
            reconcileTaskSubtasks(db, taskId, user.id, subtaskDrafts, now);
        }

        saveDb(db);
        return {
            ok: true,
            message: 'Task updated.',
            task: formatTask(db, existing),
        };
    }

    if (method === 'DELETE') {
        const taskId = Number(params.id ?? body.id);
        if (!Number.isInteger(taskId) || taskId <= 0) {
            throw new ApiError('Valid task ID is required.', 422);
        }
        const idx = db.tasks.findIndex((t) => t.id === taskId && t.user_id === user.id);
        if (idx === -1) throw new ApiError('Task not found.', 404);

        db.tasks.splice(idx, 1);
        db.subtasks = (db.subtasks || []).filter((s) => s.task_id !== taskId);
        db.notes = db.notes.filter((n) => n.task_id !== taskId);
        db.activities = db.activities.filter((a) => a.task_id !== taskId);
        saveDb(db);

        return { ok: true, deleted_id: taskId, message: 'Task permanently deleted.' };
    }

    throw new ApiError('Method not allowed.', 405);
}

function validateSubtaskDrafts(rawList) {
    if (!Array.isArray(rawList)) return [];
    const cleaned = [];
    for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const title = cleanText(item.title, 255);
        const existingId = item.id !== undefined && item.id !== null && item.id !== '' ? Number(item.id) : null;
        if (!title) {
            if (existingId) throw new ApiError('Sub-task title cannot be empty.', 422);
            continue;
        }
        const rawStart = String(item.start_date ?? '');
        if (!isValidDateInput(rawStart)) {
            throw new ApiError(`Sub-task "${title}" has an invalid start date.`, 422);
        }
        const rawDue = String(item.due_date ?? '');
        if (!isValidDateInput(rawDue)) {
            throw new ApiError(`Sub-task "${title}" has an invalid due date.`, 422);
        }
        cleaned.push({
            id: existingId,
            title,
            done: Boolean(item.done),
            start_date: validateDateYmd(rawStart),
            due_date: validateDateYmd(rawDue),
            note: cleanText(item.note ?? '', 1000, true) || null,
        });
    }
    return cleaned;
}

function createSubtaskRecord(db, taskId, userId, input, sortOrder, now, logIt = true) {
    db.subtasks = Array.isArray(db.subtasks) ? db.subtasks : [];
    const title = cleanText(input.title, 255);
    if (!title) throw new ApiError('Sub-task title is required.', 422);

    const rawStart = String(input.start_date ?? '');
    if (!isValidDateInput(rawStart)) throw new ApiError('Sub-task start date must be a valid YYYY-MM-DD date.', 422);
    const tz = safeTimezone(db.settings?.app_timezone);
    const startDate = resolveSubtaskStartDate(rawStart, now, tz);

    const rawDue = String(input.due_date ?? '');
    if (!isValidDateInput(rawDue)) throw new ApiError('Sub-task due date must be a valid YYYY-MM-DD date.', 422);
    const dueDate = validateDateYmd(rawDue);
    const note = cleanText(input.note ?? '', 1000, true) || null;
    const done = Boolean(input.done);

    const subId = db.nextIds.subtask++;
    const record = {
        id: subId,
        task_id: taskId,
        user_id: userId,
        title,
        done,
        start_date: startDate,
        due_date: dueDate,
        note,
        sort_order: sortOrder,
        created_at: now,
        updated_at: now,
        completed_at: done ? now : null,
    };
    db.subtasks.push(record);
    if (logIt) {
        logActivity(db, taskId, userId, 'subtask_added', 'Added sub-task', null, title.slice(0, 140), now);
    }
    return record;
}

function applySubtaskUpdate(db, existing, patch, userId, now) {
    const title = 'title' in patch ? cleanText(patch.title, 255) : existing.title;
    if (!title) throw new ApiError('Sub-task title cannot be empty.', 422);

    const tz = safeTimezone(db.settings?.app_timezone);
    let startDate = resolveSubtaskStartDate(existing.start_date, existing.created_at || now, tz);
    if ('start_date' in patch) {
        const rawStart = String(patch.start_date ?? '');
        if (!isValidDateInput(rawStart)) throw new ApiError('Sub-task start date must be a valid YYYY-MM-DD date.', 422);
        const parsedStart = validateDateYmd(rawStart);
        if (parsedStart) {
            startDate = parsedStart;
        }
    }

    let dueDate = existing.due_date ?? null;
    if ('due_date' in patch) {
        const rawDue = String(patch.due_date ?? '');
        if (!isValidDateInput(rawDue)) throw new ApiError('Sub-task due date must be a valid YYYY-MM-DD date.', 422);
        dueDate = validateDateYmd(rawDue);
    }

    const note = 'note' in patch ? (cleanText(patch.note ?? '', 1000, true) || null) : (existing.note ?? null);
    const done = 'done' in patch ? Boolean(patch.done) : Boolean(existing.done);
    const sortOrder = 'sort_order' in patch && Number.isFinite(Number(patch.sort_order))
        ? Number(patch.sort_order)
        : existing.sort_order;

    const oldTitle = existing.title;
    const oldDone = Boolean(existing.done);
    const oldStart = existing.start_date ?? null;
    const oldDue = existing.due_date ?? null;
    const oldNote = existing.note ?? null;

    existing.title = title;
    existing.start_date = startDate;
    existing.due_date = dueDate;
    existing.note = note;
    existing.done = done;
    existing.sort_order = sortOrder;
    existing.updated_at = now;
    if (done !== oldDone) {
        existing.completed_at = done ? now : null;
        logActivity(
            db,
            existing.task_id,
            userId,
            done ? 'subtask_completed' : 'subtask_reopened',
            done ? `Completed sub-task: ${title.slice(0, 100)}` : `Reopened sub-task: ${title.slice(0, 100)}`,
            oldDone ? 'Done' : 'Pending',
            done ? 'Done' : 'Pending',
            now
        );
    }
    if (oldNote !== note) {
        logActivity(
            db,
            existing.task_id,
            userId,
            'subtask_updated',
            `Updated sub-task progress: ${title.slice(0, 100)}`,
            oldNote ? oldNote.slice(0, 255) : null,
            note ? note.slice(0, 255) : null,
            now
        );
    } else if (oldTitle !== title || oldDue !== dueDate || oldStart !== startDate) {
        logActivity(db, existing.task_id, userId, 'subtask_updated', `Updated sub-task: ${title.slice(0, 100)}`, null, null, now);
    }
    return existing;
}

function reconcileTaskSubtasks(db, taskId, userId, drafts, now) {
    db.subtasks = Array.isArray(db.subtasks) ? db.subtasks : [];
    const existingForTask = db.subtasks.filter((s) => s.task_id === taskId && s.user_id === userId);
    const existingMap = new Map(existingForTask.map((s) => [s.id, s]));
    const keptIds = new Set();

    drafts.forEach((draft, idx) => {
        const order = idx + 1;
        if (draft.id && existingMap.has(draft.id)) {
            keptIds.add(draft.id);
            applySubtaskUpdate(
                db,
                existingMap.get(draft.id),
                {
                    title: draft.title,
                    done: draft.done,
                    start_date: draft.start_date || '',
                    due_date: draft.due_date || '',
                    note: draft.note || '',
                    sort_order: order,
                },
                userId,
                now
            );
        } else {
            const created = createSubtaskRecord(db, taskId, userId, draft, order, now, true);
            keptIds.add(created.id);
        }
    });

    const removed = existingForTask.filter((s) => !keptIds.has(s.id));
    if (removed.length > 0) {
        const removedSet = new Set(removed.map((s) => s.id));
        db.subtasks = db.subtasks.filter((s) => !removedSet.has(s.id));
        for (const r of removed) {
            logActivity(db, taskId, userId, 'subtask_deleted', `Removed sub-task: ${r.title.slice(0, 100)}`, r.title.slice(0, 140), null, now);
        }
    }
}

function handleSubtasks(method, params, body) {
    const db = loadDb();
    const user = requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);
    db.subtasks = Array.isArray(db.subtasks) ? db.subtasks : [];

    if (method === 'GET') {
        const taskId = Number(params.task_id);
        if (!Number.isInteger(taskId) || taskId <= 0) {
            throw new ApiError('Valid task_id is required.', 422);
        }
        const task = db.tasks.find((t) => t.id === taskId && t.user_id === user.id);
        if (!task) throw new ApiError('Task not found.', 404);

        const subtasks = sortSubtasksList(db.subtasks.filter((s) => s.task_id === taskId && s.user_id === user.id)).map((s) =>
            formatSubtask(s, tz)
        );
        return { ok: true, subtasks };
    }

    if (method === 'POST') {
        const taskId = Number(body.task_id ?? params.task_id);
        if (!Number.isInteger(taskId) || taskId <= 0) {
            throw new ApiError('Valid task_id is required.', 422);
        }
        const task = db.tasks.find((t) => t.id === taskId && t.user_id === user.id);
        if (!task) throw new ApiError('Parent task not found.', 404);

        const existingForTask = db.subtasks.filter((s) => s.task_id === taskId && s.user_id === user.id);
        const nextOrder = existingForTask.reduce((max, s) => Math.max(max, Number(s.sort_order) || 0), 0) + 1;
        const now = nowIso();
        const record = createSubtaskRecord(db, taskId, user.id, body, nextOrder, now, true);
        task.updated_at = now;
        saveDb(db);

        return {
            ok: true,
            message: 'Sub-task added.',
            subtask: formatSubtask(record, tz),
        };
    }

    if (method === 'PUT' || method === 'PATCH') {
        const subId = Number(body.id ?? params.id);
        if (!Number.isInteger(subId) || subId <= 0) {
            throw new ApiError('Valid sub-task ID is required.', 422);
        }
        const existing = db.subtasks.find((s) => s.id === subId && s.user_id === user.id);
        if (!existing) throw new ApiError('Sub-task not found.', 404);

        const task = db.tasks.find((t) => t.id === existing.task_id && t.user_id === user.id);
        if (!task) throw new ApiError('Parent task not found.', 404);

        const now = nowIso();
        applySubtaskUpdate(db, existing, body, user.id, now);
        task.updated_at = now;
        saveDb(db);

        return {
            ok: true,
            message: 'done' in body && Object.keys(body).length <= 2
                ? (existing.done ? 'Sub-task marked done.' : 'Sub-task reopened.')
                : 'note' in body && Object.keys(body).length <= 2
                  ? 'Sub-task update saved.'
                  : 'Sub-task updated.',
            subtask: formatSubtask(existing, tz),
        };
    }

    if (method === 'DELETE') {
        const subId = Number(params.id ?? body.id);
        if (!Number.isInteger(subId) || subId <= 0) {
            throw new ApiError('Valid sub-task ID is required.', 422);
        }
        const idx = db.subtasks.findIndex((s) => s.id === subId && s.user_id === user.id);
        if (idx === -1) throw new ApiError('Sub-task not found.', 404);

        const removed = db.subtasks[idx];
        db.subtasks.splice(idx, 1);
        const task = db.tasks.find((t) => t.id === removed.task_id && t.user_id === user.id);
        const now = nowIso();
        if (task) {
            task.updated_at = now;
            logActivity(db, task.id, user.id, 'subtask_deleted', `Removed sub-task: ${removed.title.slice(0, 100)}`, removed.title.slice(0, 140), null, now);
        }
        saveDb(db);

        return { ok: true, deleted_id: subId, message: 'Sub-task deleted.' };
    }

    throw new ApiError('Method not allowed.', 405);
}

function handleNotes(method, params, body) {
    const db = loadDb();
    const user = requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);

    if (method === 'GET') {
        const taskId = Number(params.task_id);
        if (!Number.isInteger(taskId) || taskId <= 0) {
            throw new ApiError('Valid task_id is required.', 422);
        }
        const task = db.tasks.find((t) => t.id === taskId && t.user_id === user.id);
        if (!task) throw new ApiError('Task not found.', 404);

        const notes = db.notes
            .filter((n) => n.task_id === taskId && n.user_id === user.id)
            .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
            .map((n) => ({
                id: n.id,
                content: n.content,
                created_at: n.created_at,
                created_at_formatted: formatIsoToLocal(n.created_at, tz, true),
            }));

        return { ok: true, notes };
    }

    const taskId = Number(body.task_id);
    const content = cleanText(body.content, 5000, true);
    if (!Number.isInteger(taskId) || taskId <= 0) {
        throw new ApiError('Valid task_id is required.', 422);
    }
    if (!content) {
        throw new ApiError('Progress note cannot be empty.', 422);
    }

    const task = db.tasks.find((t) => t.id === taskId && t.user_id === user.id);
    if (!task) throw new ApiError('Task not found.', 404);

    const now = nowIso();
    const noteId = db.nextIds.note++;
    db.notes.push({ id: noteId, task_id: taskId, user_id: user.id, content, created_at: now });
    task.latest_note = content;
    task.latest_note_at = now;
    task.updated_at = now;

    logActivity(db, taskId, user.id, 'note_added', 'Added progress update', null, content.slice(0, 140), now);
    saveDb(db);

    return {
        ok: true,
        message: 'Progress update added.',
        note: {
            id: noteId,
            task_id: taskId,
            content,
            created_at: now,
            created_at_formatted: formatIsoToLocal(now, tz, true),
        },
    };
}

function handleArchive(params) {
    const db = loadDb();
    const user = requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);
    const ctx = createTaskFormatContext(db);

    const userTaskById = new Map();
    for (const t of db.tasks) {
        if (t.user_id === user.id) {
            userTaskById.set(t.id, t);
        }
    }

    const completedEntries = [];
    const monthCounts = new Map();
    const yearCounts = new Map();
    let totalCompleted = 0;
    let totalCompletedTasks = 0;
    let totalCompletedSubtasks = 0;

    for (const t of db.tasks) {
        if (t.user_id === user.id && t.status === 'Completed' && t.completed_ym) {
            const formatted = formatTask(db, t, ctx);
            completedEntries.push({
                ...formatted,
                item_type: 'task',
                entry_key: `task-${t.id}`,
                parent_task_id: null,
                parent_task_title: null,
            });
            totalCompleted++;
            totalCompletedTasks++;
            monthCounts.set(t.completed_ym, (monthCounts.get(t.completed_ym) || 0) + 1);
            const yr = t.completed_ym.slice(0, 4);
            yearCounts.set(yr, (yearCounts.get(yr) || 0) + 1);
        }
    }

    for (const s of db.subtasks || []) {
        if (s.user_id !== user.id || !s.done) continue;
        const parent = userTaskById.get(s.task_id);
        if (!parent) continue;

        const completedAt = s.completed_at || s.updated_at || parent.completed_at || null;
        const completedYm = s.completed_at
            ? getLocalParts(new Date(s.completed_at), tz).ym
            : parent.completed_ym || (s.updated_at ? getLocalParts(new Date(s.updated_at), tz).ym : null);
        if (!completedYm) continue;

        const categoryName = parent.category_id ? ctx.categoryMap.get(parent.category_id) || null : null;
        const subStartDate = resolveSubtaskStartDate(s.start_date, s.created_at || completedAt, tz);
        completedEntries.push({
            id: s.id,
            item_type: 'subtask',
            entry_key: `subtask-${s.id}`,
            subtask_id: s.id,
            parent_task_id: parent.id,
            parent_task_title: parent.title,
            title: s.title,
            description: s.note || '',
            priority: normalizePriority(parent.priority) || 'Regular',
            status: 'Completed',
            category_id: parent.category_id ?? null,
            category_name: categoryName,
            start_date: subStartDate,
            start_date_formatted: formatDateDisplay(subStartDate),
            due_date: s.due_date ?? null,
            due_date_formatted: formatDateDisplay(s.due_date),
            latest_note: s.note ?? null,
            latest_note_at: s.note ? s.updated_at : null,
            latest_note_formatted: s.note ? formatIsoToLocal(s.updated_at, tz, true) : null,
            note_count: s.note ? 1 : 0,
            subtasks: [],
            subtask_count: 0,
            subtask_done_count: 0,
            completed_at: completedAt,
            completed_at_formatted: formatIsoToLocal(completedAt, tz, true),
            completed_date_short: formatIsoToLocal(completedAt, tz, false),
            completed_ym: completedYm,
            completed_month_label: formatYearMonthLabel(completedYm),
            created_at: s.created_at,
            created_at_formatted: formatIsoToLocal(s.created_at, tz, true),
            updated_at: s.updated_at,
            updated_at_formatted: formatIsoToLocal(s.updated_at, tz, true),
        });
        totalCompleted++;
        totalCompletedSubtasks++;
        monthCounts.set(completedYm, (monthCounts.get(completedYm) || 0) + 1);
        const yr = completedYm.slice(0, 4);
        yearCounts.set(yr, (yearCounts.get(yr) || 0) + 1);
    }

    const years = [...yearCounts.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([year, count]) => ({ year, count }));

    const months = [...monthCounts.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([ym, count]) => ({
            ym,
            year: ym.slice(0, 4),
            month_num: ym.slice(5, 7),
            month_name: formatMonthName(ym.slice(5, 7)),
            label: formatYearMonthLabel(ym) || ym,
            count,
        }));

    let requestedYear = String(params.year ?? '').trim();
    let requestedMonth = String(params.month ?? '').trim();

    if (/^\d{4}-\d{2}$/.test(requestedMonth)) {
        requestedYear = requestedMonth.slice(0, 4);
        requestedMonth = requestedMonth.slice(5, 7);
    }

    const validYears = years.map((y) => y.year);
    if (months.length === 0) {
        requestedYear = '';
        requestedMonth = '';
    } else if (!requestedYear && !requestedMonth) {
        requestedYear = months[0].year;
        requestedMonth = months[0].month_num;
    } else {
        if (!requestedYear || (requestedYear !== 'all' && !validYears.includes(requestedYear))) {
            requestedYear = 'all';
        }
        const scopedMonths = requestedYear === 'all' ? months : months.filter((m) => m.year === requestedYear);
        const validMonthNums = new Set(scopedMonths.map((m) => m.month_num));
        if (!requestedMonth || (requestedMonth !== 'all' && !validMonthNums.has(requestedMonth))) {
            requestedMonth = 'all';
        }
    }

    const scopedForOptions = requestedYear === 'all' ? months : months.filter((m) => m.year === requestedYear);
    const monthNumCounts = new Map();
    for (const m of scopedForOptions) {
        monthNumCounts.set(m.month_num, (monthNumCounts.get(m.month_num) || 0) + m.count);
    }
    const monthOptions = [...monthNumCounts.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([month_num, count]) => ({
            month_num,
            label: formatMonthName(month_num),
            count,
        }));

    let tasks = [];
    if (months.length > 0 && requestedYear && requestedMonth) {
        const sort = String(params.sort ?? 'completed_at');
        const dir = String(params.dir ?? 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
        const priorityFilter = String(params.priority || '').trim();
        const categoryFilter = String(params.category || '').trim();
        const searchLower = String(params.search || '').trim().toLowerCase();

        tasks = completedEntries
            .filter((item) => {
                if (requestedYear !== 'all' && (!item.completed_ym || item.completed_ym.slice(0, 4) !== requestedYear)) {
                    return false;
                }
                if (requestedMonth !== 'all' && (!item.completed_ym || item.completed_ym.slice(5, 7) !== requestedMonth)) {
                    return false;
                }
                if (priorityFilter && item.priority !== priorityFilter) {
                    return false;
                }
                if (categoryFilter && String(item.category_id || '') !== categoryFilter) {
                    return false;
                }
                if (searchLower) {
                    const hay = [
                        item.title,
                        item.description,
                        item.latest_note,
                        item.parent_task_title,
                        item.category_name,
                    ]
                        .filter(Boolean)
                        .join(' ')
                        .toLowerCase();
                    if (!hay.includes(searchLower)) return false;
                }
                return true;
            })
            .sort((a, b) => compareTasks(a, b, sort, dir, true));
    }

    return {
        ok: true,
        years,
        months,
        month_options: monthOptions,
        selected_year: requestedYear,
        selected_month: requestedMonth,
        total_completed: totalCompleted,
        total_completed_tasks: totalCompletedTasks,
        total_completed_subtasks: totalCompletedSubtasks,
        tasks,
    };
}

function handleReports() {
    const db = loadDb();
    const user = requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);
    const localNow = getLocalParts(new Date(), tz);
    const {
        totalCreated,
        totalActive,
        totalCompleted,
        highestActive,
        highActive,
        regularActive,
        lowActive,
        inProgress,
        notStarted,
        onHold,
        completedThisMonth,
        catCounts,
        dbMonthMap,
        completed,
    } = computeUserTaskMetrics(db, user.id, tz, localNow);

    const completionRate = totalCreated > 0 ? Math.round((totalCompleted / totalCreated) * 1000) / 10 : 0;
    const activeByCategory = [...catCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([label, count]) => ({ label, count }));

    const [curYear, curMonth] = localNow.ym.split('-').map(Number);
    const shortMonthFmt = getCachedFormatter('en-US', { timeZone: 'UTC', month: 'short', year: '2-digit' });
    const monthlyTrend = [];
    for (let offset = -11; offset <= 0; offset++) {
        const d = new Date(Date.UTC(curYear, curMonth - 1 + offset, 15));
        const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        const shortLabel = shortMonthFmt.format(d);
        const label = formatYearMonthLabel(ym);
        monthlyTrend.push({
            ym,
            short_label: shortLabel,
            label,
            count: dbMonthMap.get(ym) || 0,
        });
    }

    const allKeys = new Set(dbMonthMap.keys());
    allKeys.add(localNow.ym);
    const monthlyTotals = [...allKeys]
        .sort((a, b) => b.localeCompare(a))
        .map((ym) => ({
            ym,
            label: formatYearMonthLabel(ym) || ym,
            count: dbMonthMap.get(ym) || 0,
        }));

    const ctx = createTaskFormatContext(db);
    const recentCompletions = completed
        .sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''))
        .slice(0, 5)
        .map((t) => formatTask(db, t, ctx));

    const prioCounts = { Highest: highestActive, High: highActive, Regular: regularActive, Low: lowActive };

    return {
        ok: true,
        summary: {
            total_created: totalCreated,
            total_completed: totalCompleted,
            total_active: totalActive,
            completion_rate: completionRate,
            completed_this_month: completedThisMonth,
            current_month_label: formatYearMonthLabel(localNow.ym),
            highest_active: highestActive,
            high_active: highActive,
            regular_active: regularActive,
            low_active: lowActive,
        },
        active_by_priority: PRIORITY_LEVELS.map((level) => ({
            key: level,
            label: level,
            count: prioCounts[level] || 0,
        })),
        active_by_status: [
            { key: 'In Progress', label: 'In Progress', count: inProgress },
            { key: 'Not Started', label: 'Not Started', count: notStarted },
            { key: 'On Hold', label: 'On Hold', count: onHold },
        ],
        active_by_category: activeByCategory,
        monthly_trend: monthlyTrend,
        monthly_totals: monthlyTotals,
        recent_completions: recentCompletions,
    };
}

function handleSettings(method, params, body) {
    const db = loadDb();
    const user = requireAuthUser(db);

    if (method === 'GET') {
        const categories = [...db.categories]
            .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
            .map((c) => {
                const tasksInCat = db.tasks.filter((t) => t.user_id === user.id && t.category_id === c.id);
                return {
                    id: c.id,
                    name: c.name,
                    sort_order: c.sort_order,
                    total_tasks: tasksInCat.length,
                    active_tasks: tasksInCat.filter((t) => t.status !== 'Completed').length,
                };
            });

        const tzList = [...TIMEZONES];
        if (!tzList.includes(db.settings.app_timezone)) {
            tzList.unshift(db.settings.app_timezone);
        }

        return {
            ok: true,
            settings: { ...db.settings },
            categories,
            timezones: tzList,
        };
    }

    const action = String(body.action ?? params.action ?? 'update_general');

    if (action === 'update_general') {
        const appTitle = cleanText(body.app_title, 120);
        const appSubtitle = cleanText(body.app_subtitle, 180);
        const appTimezone = String(body.app_timezone ?? 'Asia/Dhaka').trim();
        let csvDateFormat = String(body.csv_date_format ?? 'm/d/Y').trim();

        if (!appTitle) throw new ApiError('Workspace title cannot be empty.', 422);
        if (!isValidTimezone(appTimezone)) throw new ApiError('Invalid timezone identifier.', 422);
        if (!['m/d/Y', 'd/m/Y', 'Y-m-d'].includes(csvDateFormat)) csvDateFormat = 'm/d/Y';

        db.settings = {
            app_title: appTitle,
            app_subtitle: appSubtitle,
            app_timezone: appTimezone,
            csv_date_format: csvDateFormat,
        };
        saveDb(db);
        return { ok: true, message: 'Workspace settings saved.', settings: { ...db.settings } };
    }

    if (action === 'add_category') {
        const name = cleanText(body.name, 80);
        if (!name) throw new ApiError('Category name is required.', 422);
        if (db.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
            throw new ApiError('A category with this name already exists.', 409);
        }
        const nextOrder = db.categories.reduce((max, c) => Math.max(max, c.sort_order), 0) + 1;
        const cat = { id: db.nextIds.category++, name, sort_order: nextOrder, created_at: nowIso() };
        db.categories.push(cat);
        saveDb(db);
        return {
            ok: true,
            message: 'Category added.',
            category: { id: cat.id, name: cat.name, sort_order: cat.sort_order, total_tasks: 0, active_tasks: 0 },
        };
    }

    if (action === 'delete_category') {
        const catId = Number(body.id);
        if (!Number.isInteger(catId) || catId <= 0) throw new ApiError('Valid category ID is required.', 422);
        const idx = db.categories.findIndex((c) => c.id === catId);
        if (idx === -1) throw new ApiError('Category not found.', 404);
        db.categories.splice(idx, 1);
        db.tasks.forEach((t) => {
            if (t.category_id === catId) t.category_id = null;
        });
        saveDb(db);
        return { ok: true, deleted_id: catId, message: 'Category deleted. Existing tasks remain intact without a category.' };
    }

    if (action === 'load_sample') {
        const count = seedSampleData(db, user.id);
        saveDb(db);
        return {
            ok: true,
            inserted_count: count,
            message: count > 0 ? `Loaded ${count} sample engineering task(s).` : 'Sample tasks are already present in your workspace.',
        };
    }

    throw new ApiError('Unknown settings action.', 400);
}

async function handleImportExport(params, body, isFormData) {
    const db = loadDb();
    const user = requireAuthUser(db);
    const tz = safeTimezone(db.settings.app_timezone);
    const action = String(params.action ?? '');

    if (action === 'preview') {
        let csvContent = '';
        let dateFormat = db.settings.csv_date_format || 'm/d/Y';

        if (isFormData && body instanceof FormData) {
            const file = body.get('csv_file');
            const fmt = String(body.get('date_format') || dateFormat);
            if (['m/d/Y', 'd/m/Y', 'Y-m-d'].includes(fmt)) dateFormat = fmt;
            if (!file || typeof file.text !== 'function' || file.size <= 0 || file.size > MAX_CSV_BYTES) {
                throw new ApiError('CSV file must be between 1 byte and 2 MB.', 422);
            }
            csvContent = await file.text();
        } else {
            csvContent = String(body.csv_text ?? '');
            const fmt = String(body.date_format ?? dateFormat);
            if (['m/d/Y', 'd/m/Y', 'Y-m-d'].includes(fmt)) dateFormat = fmt;
            if (csvContent.length > MAX_CSV_BYTES) {
                throw new ApiError('CSV content exceeds 2 MB limit.', 422);
            }
        }

        if (!csvContent.trim()) throw new ApiError('The uploaded CSV file is empty.', 422);
        const allRows = parseCsvRows(csvContent);
        if (allRows.length < 2) {
            throw new ApiError('CSV must contain a header row and at least one task row.', 422);
        }

        let headerRowIdx = -1;
        let colMap = {};
        const scanLimit = Math.min(5, allRows.length);
        for (let i = 0; i < scanLimit; i++) {
            const candidate = detectColumnMap(allRows[i]);
            if (candidate.title !== undefined) {
                headerRowIdx = i;
                colMap = candidate;
                break;
            }
        }
        if (headerRowIdx === -1 || colMap.title === undefined) {
            throw new ApiError(
                'Could not find a "Task Name" column in the CSV header. Expected columns: Task Name, Rank, Status, Start date, Notes/Updates.',
                422
            );
        }

        const existingMap = new Map();
        for (const ex of db.tasks) {
            if (ex.user_id !== user.id) continue;
            const key = cleanText(ex.title, 255).toLowerCase();
            if (key) existingMap.set(key, ex);
        }

        const seenInCsv = new Map();
        const parsedRows = [];
        let duplicateCount = 0;
        let readyCount = 0;
        const localToday = getLocalParts(new Date(), tz).ymd;

        for (let r = headerRowIdx + 1; r < allRows.length; r++) {
            const cells = allRows[r];
            const title = cleanText(cells[colMap.title] ?? '', 255);
            if (!title || title.toLowerCase() === 'task name' || title.toLowerCase() === 'core task') continue;

            const warnings = [];
            const rawRank = colMap.priority !== undefined ? String(cells[colMap.priority] ?? '').trim() : '';
            const normalizedRank = normalizePriorityValue(rawRank);
            let priority = 'Regular';
            if (normalizedRank) {
                priority = normalizedRank;
            } else if (!rawRank) {
                priority = 'Regular';
                warnings.push('Blank rank defaulted to Regular');
            } else {
                warnings.push(`Unrecognized rank '${rawRank}' defaulted to Regular`);
            }

            const rawStatus = colMap.status !== undefined ? String(cells[colMap.status] ?? '').trim() : '';
            const lowerStatus = rawStatus.toLowerCase();
            let status = 'Not Started';
            let completedDate = null;
            if (!lowerStatus || lowerStatus === 'status') {
                warnings.push('Blank status defaulted to Not Started');
            } else if (['not started', 'not_started', 'todo', 'to do', 'pending'].includes(lowerStatus)) {
                status = 'Not Started';
            } else if (['in progress', 'in_progress', 'ongoing', 'active', 'working'].includes(lowerStatus)) {
                status = 'In Progress';
            } else if (['on hold', 'on_hold', 'hold', 'paused', 'blocked', 'waiting'].includes(lowerStatus)) {
                status = 'On Hold';
            } else if (['completed', 'done', 'finished', 'closed'].includes(lowerStatus)) {
                status = 'Completed';
            } else {
                warnings.push(`Unrecognized status '${rawStatus}' defaulted to Not Started`);
            }

            const rawStart = colMap.start_date !== undefined ? String(cells[colMap.start_date] ?? '').trim() : '';
            const startDate = parseFlexibleDate(rawStart, dateFormat);
            if (rawStart && !startDate && !['m/d/yyyy', 'mm/dd/yyyy', 'dd/mm/yyyy', 'yyyy-mm-dd', '-', 'n/a'].includes(rawStart.toLowerCase())) {
                warnings.push(`Could not parse start date '${rawStart}'`);
            }

            const rawDue = colMap.due_date !== undefined ? String(cells[colMap.due_date] ?? '').trim() : '';
            const dueDate = parseFlexibleDate(rawDue, dateFormat);

            if (status === 'Completed') {
                const rawComp = colMap.completed_date !== undefined ? String(cells[colMap.completed_date] ?? '').trim() : '';
                completedDate = parseFlexibleDate(rawComp, dateFormat) || localToday;
            }

            const note = colMap.note !== undefined ? cleanImportNote(cells[colMap.note] ?? '') : '';
            const categoryName = colMap.category !== undefined ? cleanText(cells[colMap.category] ?? '', 80) : '';
            const description = colMap.description !== undefined ? cleanText(cells[colMap.description] ?? '', 5000, true) : '';

            const normKey = title.toLowerCase();
            let isDuplicate = false;
            let duplicateReason = null;

            if (existingMap.has(normKey)) {
                isDuplicate = true;
                const ex = existingMap.get(normKey);
                duplicateReason =
                    ex.status === 'Completed'
                        ? `Already exists in Completed (${formatYearMonthLabel(ex.completed_ym) || 'History'})`
                        : `Already exists in Active Tasks (${ex.status})`;
            } else if (seenInCsv.has(normKey)) {
                isDuplicate = true;
                duplicateReason = `Duplicate row inside CSV (row ${seenInCsv.get(normKey)})`;
            } else {
                seenInCsv.set(normKey, r + 1);
            }

            if (isDuplicate) duplicateCount++;
            else readyCount++;

            parsedRows.push({
                row_num: r + 1,
                title,
                priority,
                status,
                start_date: startDate,
                due_date: dueDate,
                completed_date: completedDate,
                category_name: categoryName,
                note,
                description,
                is_duplicate: isDuplicate,
                duplicate_reason: duplicateReason,
                selected: !isDuplicate,
                warnings,
            });
        }

        if (parsedRows.length === 0) {
            throw new ApiError('No valid task rows were found after the header row.', 422);
        }

        return {
            ok: true,
            rows: parsedRows,
            total_rows: parsedRows.length,
            ready_count: readyCount,
            duplicate_count: duplicateCount,
            detected_columns: Object.keys(colMap),
            date_format: dateFormat,
        };
    }

    if (action === 'confirm') {
        const rows = body.rows;
        if (!Array.isArray(rows) || rows.length === 0) {
            throw new ApiError('No rows selected for import.', 422);
        }
        if (rows.length > 1000) {
            throw new ApiError('A single import batch cannot exceed 1,000 rows.', 422);
        }

        const catMap = new Map(db.categories.map((c) => [c.name.toLowerCase(), c.id]));
        let maxOrder = db.categories.reduce((max, c) => Math.max(max, c.sort_order), 0);
        const now = nowIso();
        const localToday = getLocalParts(new Date(), tz).ymd;
        let importedCount = 0;
        let skippedCount = 0;

        for (const row of rows) {
            if (!row || typeof row !== 'object') {
                skippedCount++;
                continue;
            }
            const title = cleanText(row.title, 255);
            if (!title) {
                skippedCount++;
                continue;
            }

            const priority = normalizePriority(row.priority ?? 'Regular') || 'Regular';
            const rawStatus = String(row.status ?? 'Not Started').trim();
            const isCompleted = rawStatus.toLowerCase() === 'completed';
            const status = isCompleted ? 'Completed' : (normalizeActiveStatus(rawStatus) || 'Not Started');

            const startDate = validateDateYmd(row.start_date ?? '');
            const dueDate = validateDateYmd(row.due_date ?? '');
            const description = cleanText(row.description ?? '', 5000, true);
            const note = cleanImportNote(row.note ?? '');

            let categoryId = null;
            const catName = cleanText(row.category_name ?? '', 80);
            if (catName) {
                const catKey = catName.toLowerCase();
                if (catMap.has(catKey)) {
                    categoryId = catMap.get(catKey);
                } else {
                    maxOrder++;
                    const newCat = { id: db.nextIds.category++, name: catName, sort_order: maxOrder, created_at: now };
                    db.categories.push(newCat);
                    categoryId = newCat.id;
                    catMap.set(catKey, newCat.id);
                }
            }

            let completedAt = null;
            let completedYm = null;
            if (isCompleted) {
                const compYmd = validateDateYmd(row.completed_date ?? '') || localToday;
                completedYm = compYmd.slice(0, 7);
                completedAt = `${compYmd}T12:00:00.000Z`;
            }

            const taskId = db.nextIds.task++;
            db.tasks.push({
                id: taskId,
                user_id: user.id,
                title,
                description: description || null,
                priority,
                status,
                status_before_complete: isCompleted ? 'In Progress' : status,
                category_id: categoryId,
                start_date: startDate,
                due_date: dueDate,
                latest_note: note || null,
                latest_note_at: note ? now : null,
                completed_at: completedAt,
                completed_ym: completedYm,
                created_at: now,
                updated_at: now,
            });

            logActivity(db, taskId, user.id, 'imported', `Imported from CSV (${priority}, ${status})`, null, status, now);
            if (note) {
                db.notes.push({ id: db.nextIds.note++, task_id: taskId, user_id: user.id, content: note, created_at: now });
                logActivity(db, taskId, user.id, 'note_added', 'Imported initial note', null, note.slice(0, 140), now);
            }
            importedCount++;
        }

        saveDb(db);
        return {
            ok: true,
            imported_count: importedCount,
            skipped_count: skippedCount,
            message: `Imported ${importedCount} task(s) successfully.`,
        };
    }

    throw new ApiError('Unknown import/export action.', 400);
}

export async function handleLocalApi(path, options = {}) {
    const { method = 'GET', params = {}, body = null, isFormData = false } = options;
    const upperMethod = method.toUpperCase();

    const [cleanPath, rawQuery] = String(path).replace(/^\/+/, '').split('?');
    const mergedParams = { ...params };
    if (rawQuery) {
        const sp = new URLSearchParams(rawQuery);
        for (const [k, v] of sp.entries()) {
            if (mergedParams[k] === undefined) mergedParams[k] = v;
        }
    }

    const reqBody = body && typeof body === 'object' ? body : {};

    if (cleanPath === 'api/auth.php') {
        return handleAuth(String(mergedParams.action ?? 'status'), upperMethod, reqBody);
    }
    if (cleanPath === 'api/dashboard.php') {
        return handleDashboard();
    }
    if (cleanPath === 'api/tasks.php') {
        return handleTasks(upperMethod, mergedParams, reqBody);
    }
    if (cleanPath === 'api/subtasks.php') {
        return handleSubtasks(upperMethod, mergedParams, reqBody);
    }
    if (cleanPath === 'api/notes.php') {
        return handleNotes(upperMethod, mergedParams, reqBody);
    }
    if (cleanPath === 'api/archive.php') {
        return handleArchive(mergedParams);
    }
    if (cleanPath === 'api/reports.php') {
        return handleReports();
    }
    if (cleanPath === 'api/settings.php') {
        return handleSettings(upperMethod, mergedParams, reqBody);
    }
    if (cleanPath === 'api/import_export.php') {
        return handleImportExport(mergedParams, reqBody, isFormData);
    }

    throw new ApiError(`Unknown endpoint: ${cleanPath}`, 404);
}
