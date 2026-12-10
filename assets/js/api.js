/**
 * Client-side API bridge routing requests to localBackend.js (GitHub Pages static mode)
 * and triggering browser-native CSV / JSON file downloads.
 */

import {
    buildCsvExportData,
    clearRememberedLogin,
    exportWorkspaceBackupJson,
    getBootstrapState,
    getRememberedLogin,
    handleLocalApi,
    importWorkspaceBackupJson,
    invalidateDbCache,
    resetLocalWorkspace,
} from './localBackend.js';

export {
    clearRememberedLogin,
    getBootstrapState,
    getRememberedLogin,
    importWorkspaceBackupJson,
    invalidateDbCache,
    resetLocalWorkspace,
};

export function getBasePath() {
    return '';
}

export function getCsrfToken() {
    return 'local-static-token';
}

export function setCsrfToken() {}

export async function apiRequest(path, options = {}) {
    return handleLocalApi(path, options);
}

export function triggerFileDownload(filename, content, mimeType = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsvExport(scope = 'all', month = '', year = '') {
    const { filename, content } = buildCsvExportData(scope, month, year);
    triggerFileDownload(filename, content, 'text/csv;charset=utf-8');
}

export function downloadJsonBackup() {
    const { filename, content } = exportWorkspaceBackupJson();
    triggerFileDownload(filename, content, 'application/json;charset=utf-8');
}
