/**
 * Persistência local segura via localStorage para histórico, sessão em andamento
 * e preferências, além de exportação em TXT e CSV (compatível com Excel/Numbers PT-BR).
 */

import { INTENSITY_LABELS, computeStats } from './timer.js';
import { formatEvolutionReport, formatLocalDate, formatLocalTime } from './report.js';

const KEY_HISTORY = 'du_history_v1';
const KEY_ACTIVE = 'du_active_session_v1';
const KEY_PREFS = 'du_prefs_v1';

const DEFAULT_PREFS = {
  soundEnabled: true,
  theme: 'light', // 'light' | 'dark'
  reportMode: 'full', // 'full' | 'short'
};

function readJson(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeKey(key) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // ignora
  }
}

export function loadHistory() {
  const data = readJson(KEY_HISTORY, []);
  return Array.isArray(data) ? data : [];
}

/**
 * Insere ou atualiza um registro pelo `id` (evita duplicação se o usuário
 * editar observações ou identificação após já ter salvo).
 */
export function saveHistoryEntry(entry) {
  const history = loadHistory();
  const normalized = {
    ...entry,
    savedAt: entry.savedAt || Date.now(),
  };
  const existingIdx = history.findIndex((item) => item.id === normalized.id);
  let next;
  if (existingIdx >= 0) {
    next = [...history];
    next[existingIdx] = normalized;
  } else {
    next = [normalized, ...history];
  }
  const ok = writeJson(KEY_HISTORY, next);
  return { ok, history: next, entry: normalized };
}

export function deleteHistoryEntry(id) {
  const next = loadHistory().filter((item) => item.id !== id);
  const ok = writeJson(KEY_HISTORY, next);
  return { ok, history: next };
}

export function clearHistory() {
  removeKey(KEY_HISTORY);
  return [];
}

export function saveActiveSession(state) {
  if (!state || state.status === 'idle') {
    removeKey(KEY_ACTIVE);
    return true;
  }
  return writeJson(KEY_ACTIVE, state);
}

export function loadActiveSession() {
  const state = readJson(KEY_ACTIVE, null);
  if (!state || typeof state !== 'object' || !state.status) return null;
  return state;
}

export function clearActiveSession() {
  removeKey(KEY_ACTIVE);
}

export function loadPrefs() {
  const stored = readJson(KEY_PREFS, {});
  return {
    ...DEFAULT_PREFS,
    ...(stored && typeof stored === 'object' ? stored : {}),
  };
}

export function savePrefs(partial) {
  const next = { ...loadPrefs(), ...partial };
  writeJson(KEY_PREFS, next);
  return next;
}

function escapeCsvCell(value) {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/[;"\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildHistoryTxt(history) {
  if (!history || history.length === 0) {
    return 'Histórico de Dinâmica Uterina vazio.\n';
  }
  const divider = '\n' + '─'.repeat(44) + '\n\n';
  const header = `HISTÓRICO DE DINÂMICA UTERINA\nRegistros: ${history.length}\nExportado em: ${formatLocalDate(Date.now())} ${formatLocalTime(Date.now())}\n${'='.repeat(44)}\n\n`;
  return header + history.map((entry) => formatEvolutionReport(entry, 'full')).join(divider) + '\n';
}

export function buildHistoryCsv(history) {
  const BOM = '\uFEFF';
  const headers = [
    'Data',
    'Hora Início',
    'Hora Fim',
    'Identificação',
    'Duração Avaliada (s)',
    'Contrações',
    'Duração Média (s)',
    'Intervalo Médio (s)',
    'Intensidade',
    'Detalhes',
    'Observações',
  ];

  const rows = [headers.join(';')];
  for (const entry of history || []) {
    const startTs = entry.sessionStartTs ?? Date.now();
    const endTs = entry.sessionEndTs ?? startTs + (entry.durationMs || 600000);
    const stats = computeStats(entry);
    const details = (entry.contractions || [])
      .map((c) => {
        const iLabel = c.intensity ? INTENSITY_LABELS[c.intensity] : 'N/I';
        return `#${c.index}:${c.durationSec}s(${iLabel})`;
      })
      .join(' | ');

    rows.push(
      [
        formatLocalDate(startTs),
        formatLocalTime(startTs),
        formatLocalTime(endTs),
        entry.patientLabel || '',
        stats.observedSec,
        stats.count,
        stats.avgDurationSec ?? '',
        stats.avgIntervalSec ?? '',
        stats.intensitySummary === '—' ? 'Ausente' : stats.intensitySummary,
        details,
        entry.notes || '',
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  }
  return BOM + rows.join('\r\n') + '\r\n';
}

export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
