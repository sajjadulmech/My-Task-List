/**
 * Dependency-free accessible SVG chart renderers for Reports & Statistics.
 */

import { escapeHtml } from './utils.js';

function getChartTheme() {
    const styles = typeof window !== 'undefined' && document.documentElement
        ? getComputedStyle(document.documentElement)
        : null;
    const token = (name, fallback) => styles?.getPropertyValue(name).trim() || fallback;

    return {
        grid: token('--chart-grid', '#DCE9E8'),
        axisText: token('--chart-axis-text', '#647782'),
        barActive: token('--chart-bar-active', '#16A36A'),
        barEmpty: token('--chart-bar-empty', '#DCE9E8'),
        barLabel: token('--chart-bar-label', '#117A50'),
        line: token('--chart-line', '#009B91'),
        dotFill: token('--chart-dot-fill', '#FFFFFF'),
    };
}

export function renderMonthlyTrendChart(container, monthlyTrend) {
    if (!container) return;
    if (!monthlyTrend || monthlyTrend.length === 0) {
        container.innerHTML = `<p class="empty-state__desc">No completion trend data available yet.</p>`;
        return;
    }

    const theme = getChartTheme();
    const width = 760;
    const height = 250;
    const padLeft = 40;
    const padRight = 20;
    const padTop = 26;
    const padBottom = 42;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxVal = Math.max(4, ...monthlyTrend.map((m) => m.count));
    const stepCount = 4;
    const yStep = Math.ceil(maxVal / stepCount);
    const yMax = yStep * stepCount;

    const barGap = 12;
    const slotW = plotW / monthlyTrend.length;
    const barW = Math.max(16, Math.min(36, slotW - barGap));

    let gridSvg = '';
    for (let i = 0; i <= stepCount; i++) {
        const val = i * yStep;
        const y = padTop + plotH - (val / yMax) * plotH;
        gridSvg += `
            <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="${theme.grid}" stroke-width="1" />
            <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${theme.axisText}" font-family="inherit">${val}</text>
        `;
    }

    let barsSvg = '';
    const linePoints = [];

    monthlyTrend.forEach((item, idx) => {
        const cx = padLeft + idx * slotW + slotW / 2;
        const x = cx - barW / 2;
        const barH = (item.count / yMax) * plotH;
        const y = padTop + plotH - barH;
        linePoints.push(`${cx.toFixed(1)},${y.toFixed(1)}`);

        const fill = item.count > 0 ? theme.barActive : theme.barEmpty;
        const labelY = height - 16;

        barsSvg += `
            <g class="chart-bar-group">
                <title>${escapeHtml(item.label)}: ${item.count} completed</title>
                <rect x="${x.toFixed(1)}" y="${Math.max(padTop, y).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, barH).toFixed(1)}" rx="4" fill="${fill}" opacity="0.88" />
                ${item.count > 0 ? `<text x="${cx.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="${theme.barLabel}" font-family="inherit">${item.count}</text>` : ''}
                <text x="${cx.toFixed(1)}" y="${labelY}" text-anchor="middle" font-size="11" fill="${theme.axisText}" font-family="inherit">${escapeHtml(item.short_label)}</text>
            </g>
        `;
    });

    const polyline = `<polyline fill="none" stroke="${theme.line}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${linePoints.join(' ')}" opacity="0.75" />`;
    const dots = linePoints.map((pt, idx) => {
        const [x, y] = pt.split(',');
        const item = monthlyTrend[idx];
        return `<circle cx="${x}" cy="${y}" r="3.5" fill="${theme.dotFill}" stroke="${theme.line}" stroke-width="2"><title>${escapeHtml(item.label)}: ${item.count} completed</title></circle>`;
    }).join('');

    container.innerHTML = `
        <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Monthly task completion trend chart">
            ${gridSvg}
            ${barsSvg}
            ${polyline}
            ${dots}
        </svg>
    `;
}

export function renderBreakdownBars(container, items, total, colorResolver) {
    if (!container) return;
    if (!items || items.length === 0) {
        container.innerHTML = `<p class="empty-state__desc">No active tasks to summarize yet.</p>`;
        return;
    }

    const safeTotal = Math.max(1, total);
    container.innerHTML = `<div class="breakdown-list">${items.map((item) => {
        const pct = total > 0 ? Math.round((item.count / safeTotal) * 100) : 0;
        const fillCls = colorResolver(item);
        return `
            <div class="breakdown-item">
                <div class="breakdown-item__top">
                    <span class="breakdown-item__label">${escapeHtml(item.label)}</span>
                    <span class="breakdown-item__val">${item.count} <span style="color:var(--ink-muted);font-weight:500;">(${pct}%)</span></span>
                </div>
                <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${escapeHtml(item.label)}: ${item.count} tasks (${pct}%)">
                    <div class="progress-fill ${fillCls}" style="width: ${pct}%"></div>
                </div>
            </div>
        `;
    }).join('')}</div>`;
}
