/**
 * Aplicação principal — Dinâmica Uterina (PWA estático, 100% local)
 */

import {
  DEFAULT_DURATION_MS,
  INTENSITY_LABELS,
  INTENSITY_PLUS,
  checkExpiry,
  computeStats,
  createInitialState,
  deleteContraction,
  discardActiveContraction,
  finishSession,
  formatDurationSec,
  formatIntervalSec,
  formatMMSS,
  formatOffsetMMSS,
  getActiveContractionSec,
  getElapsedMs,
  getRemainingMs,
  setActiveIntensity,
  setContractionIntensity,
  startContraction,
  startSession,
  stopContraction,
} from './js/timer.js';
import { createWakeLockManager } from './js/wakelock.js';
import { createAudioManager } from './js/audio.js';
import {
  copyTextToClipboard,
  formatEvolutionReport,
  formatLocalDate,
  formatLocalISODate,
  formatLocalTime,
  shareReport,
} from './js/report.js';
import {
  buildHistoryCsv,
  buildHistoryTxt,
  clearActiveSession,
  clearHistory,
  deleteHistoryEntry,
  downloadTextFile,
  loadActiveSession,
  loadHistory,
  loadPrefs,
  saveActiveSession,
  saveHistoryEntry,
  savePrefs,
} from './js/storage.js';
import { createMiniContractionChart, renderContractionChart } from './js/chart.js';

const INTENSITY_CYCLE = ['fraca', 'moderada', 'forte', null];
const DOUBLE_TAP_GUARD_MS = 300;

// Permite override opcional via ?duration=<segundos> (útil para testes)
function resolveDurationMs() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('duration');
  if (raw !== null) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 3600) {
      return Math.round(parsed) * 1000;
    }
  }
  return DEFAULT_DURATION_MS;
}

const configuredDurationMs = resolveDurationMs();
let prefs = loadPrefs();
let history = loadHistory();
let state = createInitialState(configuredDurationMs);
let currentTab = 'timer'; // 'timer' | 'history'
let tickTimerId = null;
let toastTimerId = null;
let copyResetTimerId = null;
let detailCopyResetTimerId = null;
let detailEntryId = null;
let confirmCallback = null;
let isSavedCurrent = false;
let lastContractionStartClickTs = 0;
let lastFocusedBeforeDetail = null;
let lastFocusedBeforeConfirm = null;
let selectedLiveChartId = null;
let selectedReportChartId = null;
let selectedDetailChartId = null;
let lastLiveChartSecond = -1;

// Referências DOM
const els = {
  metaThemeColor: document.getElementById('meta-theme-color'),
  metaAppleBar: document.getElementById('meta-apple-status-bar'),
  wakeLockVideo: document.getElementById('wakelock-video'),
  wakeLockBadge: document.getElementById('wakelock-badge'),
  wakeLockLabel: document.getElementById('wakelock-label'),
  offlineBadge: document.getElementById('offline-badge'),

  btnSoundToggle: document.getElementById('btn-sound-toggle'),
  iconSoundOn: document.getElementById('icon-sound-on'),
  iconSoundOff: document.getElementById('icon-sound-off'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  iconThemeMoon: document.getElementById('icon-theme-moon'),
  iconThemeSun: document.getElementById('icon-theme-sun'),

  mainTabs: document.getElementById('main-tabs'),
  tabTimer: document.getElementById('tab-timer'),
  tabHistory: document.getElementById('tab-history'),
  historyCountBadge: document.getElementById('history-count-badge'),

  viewTimer: document.getElementById('view-timer'),
  viewReport: document.getElementById('view-report'),
  viewHistory: document.getElementById('view-history'),

  heroCard: document.getElementById('hero-timer-card'),
  timerCaption: document.getElementById('timer-caption'),
  btnEndEarly: document.getElementById('btn-end-early'),
  timerDisplay: document.getElementById('timer-display'),
  progressBar: document.getElementById('timer-progress-bar'),
  progressFill: document.getElementById('timer-progress-fill'),
  metricCount: document.getElementById('metric-count'),
  metricInterval: document.getElementById('metric-interval'),
  metricDuration: document.getElementById('metric-duration'),

  idlePanel: document.getElementById('idle-panel'),
  patientInput: document.getElementById('patient-input'),
  btnTestSound: document.getElementById('btn-test-sound'),

  liveListPanel: document.getElementById('live-list-panel'),
  liveChartContainer: document.getElementById('live-chart-container'),
  contractionList: document.getElementById('contraction-list'),

  dockIdle: document.getElementById('dock-idle'),
  btnStartSession: document.getElementById('btn-start-session'),
  ctaStartSub: document.getElementById('cta-start-sub'),

  dockWaiting: document.getElementById('dock-waiting'),
  pendingIntensityBar: document.getElementById('pending-intensity-bar'),
  pendingIntensityLabel: document.getElementById('pending-intensity-label'),
  btnStartContraction: document.getElementById('btn-start-contraction'),

  dockContracting: document.getElementById('dock-contracting'),
  activeContractionNum: document.getElementById('active-contraction-num'),
  activeContractionTimer: document.getElementById('active-contraction-timer'),
  btnDiscardContraction: document.getElementById('btn-discard-contraction'),
  btnStopContraction: document.getElementById('btn-stop-contraction'),
  intensityBtns: Array.from(document.querySelectorAll('.intensity-btn')),

  // Report view
  reportBannerTitle: document.getElementById('report-banner-title'),
  reportBannerSub: document.getElementById('report-banner-sub'),
  reportKpiDu: document.getElementById('report-kpi-du'),
  reportKpiDur: document.getElementById('report-kpi-dur'),
  reportKpiInt: document.getElementById('report-kpi-int'),
  reportChartContainer: document.getElementById('report-chart-container'),
  reportContractionsCard: document.getElementById('report-contractions-card'),
  reportPendingBadge: document.getElementById('report-pending-badge'),
  reportContractionsList: document.getElementById('report-contractions-list'),
  reportPatientInput: document.getElementById('report-patient-input'),
  reportNotesInput: document.getElementById('report-notes-input'),
  btnFormatFull: document.getElementById('btn-format-full'),
  btnFormatShort: document.getElementById('btn-format-short'),
  reportPreviewText: document.getElementById('report-preview-text'),
  btnCopyReport: document.getElementById('btn-copy-report'),
  copyBtnLabel: document.getElementById('copy-btn-label'),
  btnShareReport: document.getElementById('btn-share-report'),
  btnSaveHistory: document.getElementById('btn-save-history'),
  saveBtnLabel: document.getElementById('save-btn-label'),
  btnNewSession: document.getElementById('btn-new-session'),

  // History view
  historySubtitle: document.getElementById('history-subtitle'),
  btnExportTxt: document.getElementById('btn-export-txt'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  btnClearHistory: document.getElementById('btn-clear-history'),
  historyList: document.getElementById('history-list'),
  historyEmpty: document.getElementById('history-empty'),

  // Detail modal
  detailModal: document.getElementById('detail-modal'),
  detailModalTitle: document.getElementById('detail-modal-title'),
  detailModalSub: document.getElementById('detail-modal-sub'),
  detailChartContainer: document.getElementById('detail-chart-container'),
  detailReportText: document.getElementById('detail-report-text'),
  btnCloseDetail: document.getElementById('btn-close-detail'),
  btnDetailCopy: document.getElementById('btn-detail-copy'),
  btnDetailShare: document.getElementById('btn-detail-share'),
  btnDetailDelete: document.getElementById('btn-detail-delete'),

  // Confirm modal
  confirmModal: document.getElementById('confirm-modal'),
  confirmTitle: document.getElementById('confirm-title'),
  confirmMessage: document.getElementById('confirm-message'),
  btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
  btnConfirmOk: document.getElementById('btn-confirm-ok'),

  toast: document.getElementById('toast'),
};

// Áudio e Wake Lock
const audio = createAudioManager({ initialEnabled: prefs.soundEnabled });
const wakeLock = createWakeLockManager({
  videoEl: els.wakeLockVideo,
  onStatusChange: updateWakeLockBadge,
});

function updateWakeLockBadge(mode) {
  els.wakeLockBadge.dataset.state = mode;
  if (mode === 'native') {
    els.wakeLockLabel.textContent = 'Tela ativa';
  } else if (mode === 'fallback') {
    els.wakeLockLabel.textContent = 'Tela ativa (iOS)';
  } else if (mode === 'unsupported') {
    els.wakeLockLabel.textContent = 'Sem bloqueio de tela';
  } else {
    els.wakeLockLabel.textContent = 'Pronto';
  }
}

function showToast(msg, durationMs = 2400) {
  if (toastTimerId) clearTimeout(toastTimerId);
  els.toast.textContent = msg;
  els.toast.hidden = false;
  toastTimerId = setTimeout(() => {
    els.toast.hidden = true;
    toastTimerId = null;
  }, durationMs);
}

function openConfirm({ title, message, okText = 'Confirmar', danger = false, onConfirm }) {
  lastFocusedBeforeConfirm = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  els.confirmTitle.textContent = title;
  els.confirmMessage.textContent = message;
  els.btnConfirmOk.textContent = okText;
  els.btnConfirmOk.classList.toggle('primary-btn', !danger);
  els.btnConfirmOk.classList.toggle('danger-btn', danger);
  confirmCallback = onConfirm;
  els.confirmModal.hidden = false;
  els.btnConfirmCancel.focus({ preventScroll: true });
}

function closeConfirm() {
  els.confirmModal.hidden = true;
  confirmCallback = null;
  if (lastFocusedBeforeConfirm && typeof lastFocusedBeforeConfirm.focus === 'function') {
    lastFocusedBeforeConfirm.focus({ preventScroll: true });
  }
  lastFocusedBeforeConfirm = null;
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  els.btnThemeToggle.setAttribute('aria-pressed', String(isDark));
  els.iconThemeMoon.hidden = isDark;
  els.iconThemeSun.hidden = !isDark;
  const color = isDark ? '#121D23' : '#0F766E';
  els.metaThemeColor.setAttribute('content', color);
  els.metaAppleBar.setAttribute('content', isDark ? 'black-translucent' : 'default');
}

function applySoundPref(enabled) {
  audio.setEnabled(enabled);
  els.btnSoundToggle.setAttribute('aria-pressed', String(enabled));
  els.iconSoundOn.hidden = !enabled;
  els.iconSoundOff.hidden = enabled;
}

function updateStartSubtitle() {
  const totalSec = Math.round(state.durationMs / 1000);
  if (totalSec === 600) {
    els.ctaStartSub.textContent = 'Avaliação padrão de 10 minutos';
  } else if (totalSec % 60 === 0) {
    els.ctaStartSub.textContent = `Avaliação de ${Math.round(totalSec / 60)} minutos`;
  } else {
    els.ctaStartSub.textContent = `Modo de teste (${totalSec}s)`;
  }
}

function persistState() {
  saveActiveSession(state);
}

function stopTickLoop() {
  if (tickTimerId !== null) {
    clearInterval(tickTimerId);
    tickTimerId = null;
  }
}

function startTickLoop() {
  stopTickLoop();
  tickTimerId = setInterval(() => {
    tick();
  }, 200);
}

function completeExpiredSession(expiredState) {
  state = expiredState;
  stopTickLoop();
  persistState();
  wakeLock.release();
  audio.playCompletionChime();
  isSavedCurrent = false;
  showToast('Tempo concluído! Confira o relatório.');
  render();
}

function handlePossibleExpiry(now = Date.now()) {
  if (state.status !== 'running') return false;
  const res = checkExpiry(state, now);
  if (res.expired) {
    completeExpiredSession(res.state);
    return true;
  }
  return false;
}

function tick() {
  if (state.status !== 'running') {
    stopTickLoop();
    return;
  }
  const now = Date.now();
  if (handlePossibleExpiry(now)) {
    return;
  }
  updateTimerDigitsOnly(now);
}

function refreshLiveChart(now = Date.now()) {
  if (!els.liveChartContainer || state.status !== 'running') return;
  renderContractionChart(els.liveChartContainer, state, {
    now,
    selectedId: selectedLiveChartId,
    onSelect: (id) => {
      selectedLiveChartId = id;
      refreshLiveChart();
    },
  });
}

function updateTimerDigitsOnly(now = Date.now()) {
  const rem = getRemainingMs(state, now);
  const elapsed = getElapsedMs(state, now);
  const pct = Math.min(100, Math.max(0, (elapsed / state.durationMs) * 100));

  els.timerDisplay.textContent = formatMMSS(rem);
  els.progressFill.style.width = `${pct.toFixed(1)}%`;
  els.progressBar.setAttribute('aria-valuenow', String(Math.round(pct)));

  if (state.activeContraction) {
    const sec = getActiveContractionSec(state, now);
    els.activeContractionTimer.textContent =
      sec >= 120
        ? `${formatOffsetMMSS(sec)} · ${sec}s (≥2 min)`
        : `${formatOffsetMMSS(sec)} · ${sec}s`;
  }

  if (state.status === 'running') {
    const wholeSec = Math.floor(elapsed / 1000);
    if (wholeSec !== lastLiveChartSecond) {
      lastLiveChartSecond = wholeSec;
      refreshLiveChart(now);
    }
  }
}

function renderContractionList() {
  const list = [...state.contractions].reverse();
  if (list.length === 0) {
    els.contractionList.innerHTML =
      '<div class="contraction-empty">Nenhuma contração registrada ainda.<br>Toque em <strong>Iniciar Contração</strong> ao perceber a primeira.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const c of list) {
    const row = document.createElement('div');
    row.className = 'contraction-row';

    const idx = document.createElement('span');
    idx.className = 'c-index';
    idx.textContent = String(c.index);

    const info = document.createElement('div');
    info.className = 'c-info';

    const mainLine = document.createElement('div');
    mainLine.className = 'c-main-line';
    const dur = document.createElement('span');
    dur.className = 'c-duration';
    dur.textContent = formatDurationSec(c.durationSec);
    mainLine.appendChild(dur);

    if (c.intervalSec !== null) {
      const iv = document.createElement('span');
      iv.className = 'c-interval';
      iv.title = 'Intervalo obstétrico (início a início)';
      iv.textContent = `Int. ${formatIntervalSec(c.intervalSec)}`;
      mainLine.appendChild(iv);
    }

    const endOffset =
      typeof c.endOffsetSec === 'number' && Number.isFinite(c.endOffsetSec)
        ? c.endOffsetSec
        : c.offsetSec + c.durationSec;
    const periodStr = `${formatOffsetMMSS(c.offsetSec)}–${formatOffsetMMSS(endOffset)}`;

    const offset = document.createElement('div');
    offset.className = 'c-offset';
    offset.textContent =
      c.restSec !== null && c.restSec !== undefined
        ? `${periodStr} · Repouso ${formatIntervalSec(c.restSec)}`
        : `Período ${periodStr}`;

    info.appendChild(mainLine);
    info.appendChild(offset);

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'c-intensity-chip';
    if (c.intensity) {
      chip.dataset.intensity = c.intensity;
      chip.textContent = `${INTENSITY_LABELS[c.intensity]} ${INTENSITY_PLUS[c.intensity]}`;
    } else {
      chip.textContent = 'Classificar';
    }
    chip.setAttribute('aria-label', `Alterar intensidade da contração ${c.index}`);
    chip.addEventListener('click', () => {
      const curIdx = INTENSITY_CYCLE.indexOf(c.intensity || null);
      const next = INTENSITY_CYCLE[(curIdx + 1) % INTENSITY_CYCLE.length];
      state = setContractionIntensity(state, c.id, next);
      persistState();
      render();
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'c-del-btn';
    del.setAttribute('aria-label', `Remover contração ${c.index}`);
    del.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>';
    del.addEventListener('click', () => {
      openConfirm({
        title: `Remover contração #${c.index}?`,
        message: 'Os índices e intervalos das demais contrações serão recalculados automaticamente.',
        okText: 'Remover',
        danger: true,
        onConfirm: () => {
          state = deleteContraction(state, c.id);
          persistState();
          render();
          showToast('Contração removida.');
        },
      });
    });

    row.appendChild(idx);
    row.appendChild(info);
    row.appendChild(chip);
    row.appendChild(del);
    frag.appendChild(row);
  }
  els.contractionList.innerHTML = '';
  els.contractionList.appendChild(frag);
}

function renderReportView() {
  const stats = computeStats(state);
  const totalWindowSec = Math.round(state.durationMs / 1000);
  const windowLabel = totalWindowSec % 60 === 0 ? `${Math.round(totalWindowSec / 60)}'` : `${totalWindowSec}s`;
  const obsLabel = formatOffsetMMSS(stats.observedSec);

  if (state.endedEarly) {
    els.reportBannerTitle.textContent = 'Dinâmica encerrada manualmente';
    els.reportBannerSub.textContent = `Tempo observado: ${obsLabel} — avaliação parcial antes de salvar`;
    els.reportKpiDu.textContent = `${stats.count}/${obsLabel}`;
  } else {
    els.reportBannerTitle.textContent = 'Dinâmica concluída';
    const durDesc = totalWindowSec === 600 ? '10 minutos completos' : `${windowLabel} concluídos`;
    els.reportBannerSub.textContent = `${durDesc} — confira o relatório abaixo`;
    els.reportKpiDu.textContent = `${stats.count}/${windowLabel}`;
  }

  els.reportKpiDur.textContent = formatDurationSec(stats.avgDurationSec);
  els.reportKpiInt.textContent = formatIntervalSec(stats.avgIntervalSec);

  // Inputs sincronizados sem quebrar foco
  if (document.activeElement !== els.reportPatientInput) {
    els.reportPatientInput.value = state.patientLabel || '';
  }
  if (document.activeElement !== els.reportNotesInput) {
    els.reportNotesInput.value = state.notes || '';
  }

  // Lista completa e editável de contrações registradas na prévia
  const totalCount = state.contractions.length;
  const unclassifiedCount = state.contractions.filter((c) => !c.intensity).length;
  els.reportContractionsCard.hidden = totalCount === 0;
  els.reportContractionsCard.classList.toggle('has-pending', unclassifiedCount > 0);
  if (unclassifiedCount > 0) {
    els.reportPendingBadge.hidden = false;
    els.reportPendingBadge.textContent =
      unclassifiedCount === 1
        ? '1 sem intensidade'
        : `${unclassifiedCount} sem intensidade`;
  } else {
    els.reportPendingBadge.hidden = true;
  }

  if (totalCount > 0) {
    const frag = document.createDocumentFragment();
    for (const c of state.contractions) {
      const row = document.createElement('div');
      row.className = 'report-contraction-row';

      const lbl = document.createElement('span');
      lbl.className = 'pending-label';
      lbl.textContent = `#${c.index} (${c.durationSec}s)`;

      const pills = document.createElement('div');
      pills.className = 'pending-pills';
      for (const level of ['fraca', 'moderada', 'forte']) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `pill-btn pill-${level}`;
        const active = c.intensity === level;
        b.setAttribute('aria-pressed', String(active));
        b.textContent = `${level === 'moderada' ? 'Mod.' : INTENSITY_LABELS[level]} ${INTENSITY_PLUS[level]}`;
        b.addEventListener('click', () => {
          const next = c.intensity === level ? null : level;
          state = setContractionIntensity(state, c.id, next);
          if (isSavedCurrent) {
            const res = saveHistoryEntry(state);
            if (res.ok) {
              history = res.history;
            }
          }
          persistState();
          renderReportView();
          renderHistoryView();
        });
        pills.appendChild(b);
      }

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'c-del-btn';
      del.setAttribute('aria-label', `Remover contração ${c.index}`);
      del.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>';
      del.addEventListener('click', () => {
        openConfirm({
          title: `Remover contração #${c.index}?`,
          message: 'Os índices, médias e o texto do relatório serão atualizados automaticamente.',
          okText: 'Remover',
          danger: true,
          onConfirm: () => {
            state = deleteContraction(state, c.id);
            if (isSavedCurrent) {
              const res = saveHistoryEntry(state);
              if (res.ok) {
                history = res.history;
              }
            }
            persistState();
            renderReportView();
            renderHistoryView();
            showToast('Contração removida.');
          },
        });
      });

      row.appendChild(lbl);
      row.appendChild(pills);
      row.appendChild(del);
      frag.appendChild(row);
    }
    els.reportContractionsList.innerHTML = '';
    els.reportContractionsList.appendChild(frag);
  } else {
    els.reportContractionsList.innerHTML = '';
  }

  renderContractionChart(els.reportChartContainer, state, {
    selectedId: selectedReportChartId,
    onSelect: (id) => {
      selectedReportChartId = id;
      renderReportView();
    },
  });

  const mode = prefs.reportMode === 'short' ? 'short' : 'full';
  els.btnFormatFull.classList.toggle('active', mode === 'full');
  els.btnFormatShort.classList.toggle('active', mode === 'short');
  els.btnFormatFull.setAttribute('aria-pressed', String(mode === 'full'));
  els.btnFormatShort.setAttribute('aria-pressed', String(mode === 'short'));

  els.reportPreviewText.textContent = formatEvolutionReport(state, mode);

  els.btnSaveHistory.classList.toggle('is-saved', isSavedCurrent);
  els.saveBtnLabel.textContent = isSavedCurrent
    ? 'Salvo no Histórico ✓'
    : 'Confirmar e Salvar no Histórico';
}

function renderHistoryView() {
  const count = history.length;
  els.historyCountBadge.textContent = String(count);
  els.historyCountBadge.hidden = count === 0;
  els.historySubtitle.textContent =
    count === 0
      ? 'Armazenado somente neste aparelho'
      : `${count} ${count === 1 ? 'registro salvo' : 'registros salvos'} localmente`;

  const disabled = count === 0;
  els.btnExportTxt.disabled = disabled;
  els.btnExportCsv.disabled = disabled;
  els.btnClearHistory.disabled = disabled;
  els.historyEmpty.hidden = !disabled;

  if (disabled) {
    els.historyList.innerHTML = '';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const entry of history) {
    const stats = computeStats(entry);
    const totalSec = Math.round((entry.durationMs || 600000) / 1000);
    const wLabel = entry.endedEarly
      ? formatOffsetMMSS(stats.observedSec)
      : totalSec % 60 === 0
      ? `${Math.round(totalSec / 60)}'`
      : `${totalSec}s`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-item';

    const top = document.createElement('div');
    top.className = 'history-item-top';

    const dateEl = document.createElement('span');
    dateEl.className = 'history-item-date';
    dateEl.textContent = `${formatLocalDate(entry.sessionStartTs)} · ${formatLocalTime(entry.sessionStartTs)}`;

    const pill = document.createElement('span');
    pill.className = 'history-du-pill';
    pill.textContent = `DU ${stats.count}/${wLabel}`;

    top.appendChild(dateEl);
    top.appendChild(pill);
    btn.appendChild(top);

    if (entry.patientLabel) {
      const p = document.createElement('div');
      p.className = 'history-item-patient';
      p.textContent = entry.patientLabel;
      btn.appendChild(p);
    }

    const meta = document.createElement('div');
    meta.className = 'history-item-meta';
    if (stats.count === 0) {
      meta.textContent = entry.endedEarly
        ? `Ausente em ${wLabel} (encerrada antes do término).`
        : 'Ausente — nenhuma contração registrada.';
    } else {
      const parts = [
        entry.endedEarly ? 'Parcial' : null,
        `Dur. média ${formatDurationSec(stats.avgDurationSec)}`,
        stats.avgIntervalSec ? `Int. médio ${formatIntervalSec(stats.avgIntervalSec)}` : null,
        stats.intensitySummary,
      ].filter(Boolean);
      meta.textContent = parts.join(' · ');
    }
    btn.appendChild(meta);

    // Mini-gráfico (intensidade × tempo) de cada dado salvo
    btn.appendChild(createMiniContractionChart(entry));

    btn.addEventListener('click', () => openDetailModal(entry.id));
    frag.appendChild(btn);
  }
  els.historyList.innerHTML = '';
  els.historyList.appendChild(frag);
}

function renderDetailChart(entry) {
  renderContractionChart(els.detailChartContainer, entry, {
    selectedId: selectedDetailChartId,
    onSelect: (id) => {
      selectedDetailChartId = id;
      renderDetailChart(entry);
    },
  });
}

function openDetailModal(entryId) {
  const entry = history.find((item) => item.id === entryId);
  if (!entry) return;
  lastFocusedBeforeDetail = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  detailEntryId = entry.id;
  selectedDetailChartId = null;
  els.detailModalTitle.textContent = entry.patientLabel || 'Dinâmica Uterina';
  els.detailModalSub.textContent = `${formatLocalDate(entry.sessionStartTs)} · ${formatLocalTime(entry.sessionStartTs)} – ${formatLocalTime(entry.sessionEndTs || entry.sessionStartTs)}`;
  renderDetailChart(entry);
  els.detailReportText.textContent = formatEvolutionReport(entry, 'full');
  els.btnDetailCopy.classList.remove('is-copied');
  els.btnDetailCopy.textContent = 'Copiar';
  els.detailModal.hidden = false;
  els.btnCloseDetail.focus({ preventScroll: true });
}

function closeDetailModal() {
  els.detailModal.hidden = true;
  detailEntryId = null;
  if (lastFocusedBeforeDetail && typeof lastFocusedBeforeDetail.focus === 'function') {
    lastFocusedBeforeDetail.focus({ preventScroll: true });
  }
  lastFocusedBeforeDetail = null;
}

function render() {
  renderHistoryView();

  const isRunning = state.status === 'running';
  const isFinished = state.status === 'finished';

  // Oculta abas enquanto cronometra para evitar saída acidental
  els.mainTabs.hidden = isRunning;

  if (currentTab === 'history' && !isRunning) {
    els.viewTimer.hidden = true;
    els.viewReport.hidden = true;
    els.viewHistory.hidden = false;
    els.tabTimer.classList.remove('active');
    els.tabTimer.removeAttribute('aria-current');
    els.tabHistory.classList.add('active');
    els.tabHistory.setAttribute('aria-current', 'page');
    return;
  }

  // Aba Cronômetro ativa (mostra view-timer em idle/running ou view-report em finished)
  els.tabTimer.classList.add('active');
  els.tabTimer.setAttribute('aria-current', 'page');
  els.tabHistory.classList.remove('active');
  els.tabHistory.removeAttribute('aria-current');
  els.viewHistory.hidden = true;

  if (isFinished) {
    els.viewTimer.hidden = true;
    els.viewReport.hidden = false;
    renderReportView();
    return;
  }

  els.viewTimer.hidden = false;
  els.viewReport.hidden = true;

  const contracting = Boolean(state.activeContraction);
  els.heroCard.dataset.status = isRunning ? (contracting ? 'contracting' : 'running') : 'idle';
  els.btnEndEarly.hidden = !isRunning;
  els.timerCaption.textContent = isRunning ? 'TEMPO RESTANTE' : 'DURAÇÃO DA AVALIAÇÃO';

  updateStartSubtitle();
  updateTimerDigitsOnly();

  const stats = computeStats(state);
  els.metricCount.textContent = String(stats.count);
  els.metricInterval.textContent = formatIntervalSec(stats.liveLastIntervalSec);
  els.metricDuration.textContent = formatDurationSec(stats.avgDurationSec);

  els.idlePanel.hidden = isRunning;
  els.liveListPanel.hidden = !isRunning;
  els.dockIdle.hidden = isRunning;
  els.dockWaiting.hidden = !isRunning || contracting;
  els.dockContracting.hidden = !isRunning || !contracting;

  if (!isRunning) {
    if (document.activeElement !== els.patientInput) {
      els.patientInput.value = state.patientLabel || '';
    }
  } else {
    lastLiveChartSecond = Math.floor(getElapsedMs(state) / 1000);
    refreshLiveChart();
    renderContractionList();
    if (contracting) {
      const nextNum = state.contractions.length + 1;
      els.activeContractionNum.textContent = `#${nextNum}`;
      const chosen = state.activeContraction.intensity;
      for (const btn of els.intensityBtns) {
        btn.setAttribute('aria-pressed', String(btn.dataset.intensity === chosen));
      }
      els.pendingIntensityBar.hidden = true;
    } else {
      const last = state.contractions[state.contractions.length - 1];
      if (last && !last.intensity) {
        els.pendingIntensityLabel.textContent = `Int. #${last.index}:`;
        els.pendingIntensityBar.hidden = false;
      } else {
        els.pendingIntensityBar.hidden = true;
      }
    }
  }
}

// ============================================================================
// Eventos
// ============================================================================

// Recupera AudioContext / Wake Lock no primeiro toque após reload ou suspensão do iOS
document.addEventListener(
  'pointerdown',
  () => {
    if (state.status !== 'running') return;
    audio.unlock();
    const wlMode = wakeLock.getMode();
    if (wlMode !== 'native' && wlMode !== 'fallback') {
      wakeLock.acquire();
    }
  },
  { passive: true }
);

// Fecha modais ativos via tecla Escape
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  if (!els.confirmModal.hidden) {
    closeConfirm();
  } else if (!els.detailModal.hidden) {
    closeDetailModal();
  }
});

// Mantém histórico e preferências sincronizados entre múltiplas abas
window.addEventListener('storage', (ev) => {
  if (ev.key === 'du_history_v1') {
    history = loadHistory();
    isSavedCurrent = state.status === 'finished' && history.some((item) => item.id === state.id);
    render();
  } else if (ev.key === 'du_prefs_v1') {
    prefs = loadPrefs();
    applyTheme(prefs.theme);
    applySoundPref(prefs.soundEnabled);
    if (state.status === 'finished') {
      renderReportView();
    }
  }
});

els.btnSoundToggle.addEventListener('click', () => {
  const next = !audio.isEnabled();
  applySoundPref(next);
  prefs = savePrefs({ soundEnabled: next });
  if (next) {
    audio.unlock();
    showToast('Aviso sonoro ativado.');
  } else {
    showToast('Aviso sonoro silenciado.');
  }
});

els.btnThemeToggle.addEventListener('click', () => {
  const next = prefs.theme === 'dark' ? 'light' : 'dark';
  prefs = savePrefs({ theme: next });
  applyTheme(next);
});

els.tabTimer.addEventListener('click', () => {
  currentTab = 'timer';
  render();
});

els.tabHistory.addEventListener('click', () => {
  currentTab = 'history';
  render();
});

els.patientInput.addEventListener('input', () => {
  state = { ...state, patientLabel: els.patientInput.value };
});

els.btnTestSound.addEventListener('click', () => {
  audio.unlock();
  const ok = audio.playCompletionChime({ force: true });
  showToast(ok ? 'Aviso sonoro reproduzido.' : 'Áudio indisponível neste dispositivo.');
});

els.btnStartSession.addEventListener('click', () => {
  // Desbloqueio de áudio e aquisição de Wake Lock diretamente no gesto de toque
  audio.unlock();
  wakeLock.acquire();

  state = startSession(
    { ...state, patientLabel: els.patientInput.value, durationMs: configuredDurationMs },
    Date.now()
  );
  currentTab = 'timer';
  isSavedCurrent = false;
  lastContractionStartClickTs = 0;
  selectedLiveChartId = null;
  selectedReportChartId = null;
  lastLiveChartSecond = -1;
  persistState();
  startTickLoop();
  render();
});

els.btnStartContraction.addEventListener('click', () => {
  const now = Date.now();
  if (handlePossibleExpiry(now)) return;
  audio.unlock();
  lastContractionStartClickTs = now;
  state = startContraction(state, now);
  selectedLiveChartId = state.activeContraction?.id || null;
  persistState();
  render();
});

els.btnStopContraction.addEventListener('click', () => {
  const now = Date.now();
  if (handlePossibleExpiry(now)) return;
  // Evita duplo toque acidental (bounce) logo após iniciar contração
  if (lastContractionStartClickTs && now - lastContractionStartClickTs < DOUBLE_TAP_GUARD_MS) {
    return;
  }
  state = stopContraction(state, now);
  const newest = state.contractions[state.contractions.length - 1];
  selectedLiveChartId = newest ? newest.id : null;
  persistState();
  render();
});

els.btnDiscardContraction.addEventListener('click', () => {
  if (handlePossibleExpiry(Date.now())) return;
  state = discardActiveContraction(state);
  selectedLiveChartId = null;
  persistState();
  render();
  showToast('Contração descartada.');
});

for (const btn of els.intensityBtns) {
  btn.addEventListener('click', () => {
    if (handlePossibleExpiry(Date.now())) return;
    const level = btn.dataset.intensity;
    const current = state.activeContraction?.intensity;
    state = setActiveIntensity(state, current === level ? null : level);
    persistState();
    for (const b of els.intensityBtns) {
      b.setAttribute('aria-pressed', String(b.dataset.intensity === state.activeContraction?.intensity));
    }
    refreshLiveChart();
  });
}

document.querySelectorAll('[data-pending-intensity]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (handlePossibleExpiry(Date.now())) return;
    const last = state.contractions[state.contractions.length - 1];
    if (!last) return;
    state = setContractionIntensity(state, last.id, btn.dataset.pendingIntensity);
    persistState();
    render();
  });
});

els.btnEndEarly.addEventListener('click', () => {
  openConfirm({
    title: 'Encerrar dinâmica agora?',
    message: 'A prévia do relatório será gerada como avaliação parcial com o tempo e as contrações registradas até o momento.',
    okText: 'Encerrar',
    danger: true,
    onConfirm: () => {
      const now = Date.now();
      if (handlePossibleExpiry(now)) return;
      state = finishSession(state, now, true);
      stopTickLoop();
      wakeLock.release();
      isSavedCurrent = false;
      persistState();
      render();
    },
  });
});

// Relatório
els.reportPatientInput.addEventListener('input', () => {
  state = { ...state, patientLabel: els.reportPatientInput.value };
  if (isSavedCurrent) {
    const res = saveHistoryEntry(state);
    if (res.ok) history = res.history;
  }
  persistState();
  els.reportPreviewText.textContent = formatEvolutionReport(
    state,
    prefs.reportMode === 'short' ? 'short' : 'full'
  );
  renderHistoryView();
});

els.reportNotesInput.addEventListener('input', () => {
  state = { ...state, notes: els.reportNotesInput.value };
  if (isSavedCurrent) {
    const res = saveHistoryEntry(state);
    if (res.ok) history = res.history;
  }
  persistState();
  els.reportPreviewText.textContent = formatEvolutionReport(
    state,
    prefs.reportMode === 'short' ? 'short' : 'full'
  );
});

els.btnFormatFull.addEventListener('click', () => {
  prefs = savePrefs({ reportMode: 'full' });
  renderReportView();
});

els.btnFormatShort.addEventListener('click', () => {
  prefs = savePrefs({ reportMode: 'short' });
  renderReportView();
});

els.btnCopyReport.addEventListener('click', async () => {
  const mode = prefs.reportMode === 'short' ? 'short' : 'full';
  const text = formatEvolutionReport(state, mode);
  const ok = await copyTextToClipboard(text);
  if (ok) {
    if (copyResetTimerId) clearTimeout(copyResetTimerId);
    els.btnCopyReport.classList.add('is-copied');
    els.copyBtnLabel.textContent = 'Copiado!';
    showToast('Relatório copiado.');
    copyResetTimerId = setTimeout(() => {
      els.btnCopyReport.classList.remove('is-copied');
      els.copyBtnLabel.textContent = 'Copiar';
      copyResetTimerId = null;
    }, 2000);
  } else {
    showToast('Não foi possível copiar automaticamente.');
  }
});

els.btnShareReport.addEventListener('click', async () => {
  const mode = prefs.reportMode === 'short' ? 'short' : 'full';
  const text = formatEvolutionReport(state, mode);
  const res = await shareReport({
    title: state.patientLabel ? `Dinâmica Uterina — ${state.patientLabel}` : 'Dinâmica Uterina',
    text,
  });
  if (res.status === 'shared') {
    showToast('Relatório enviado para compartilhamento.');
  } else if (res.status === 'unsupported') {
    const copied = await copyTextToClipboard(text);
    showToast(
      copied
        ? 'Compartilhamento indisponível aqui. Relatório copiado para colar no app Notas.'
        : 'Compartilhamento nativo indisponível neste navegador.'
    );
  }
});

els.btnSaveHistory.addEventListener('click', () => {
  const res = saveHistoryEntry(state);
  if (res.ok) {
    state = res.entry;
    history = res.history;
    isSavedCurrent = true;
    persistState();
    renderReportView();
    renderHistoryView();
    showToast('Dinâmica salva no histórico local.');
  } else {
    showToast('Não foi possível salvar no armazenamento local.');
  }
});

els.btnNewSession.addEventListener('click', () => {
  const proceed = () => {
    clearActiveSession();
    state = createInitialState(configuredDurationMs);
    isSavedCurrent = false;
    selectedLiveChartId = null;
    selectedReportChartId = null;
    lastLiveChartSecond = -1;
    currentTab = 'timer';
    render();
  };

  if (!isSavedCurrent) {
    openConfirm({
      title: 'Iniciar nova dinâmica?',
      message: 'Esta avaliação ainda não foi salva no histórico local. Deseja descartá-la?',
      okText: 'Descartar',
      danger: true,
      onConfirm: proceed,
    });
  } else {
    proceed();
  }
});

// Histórico
els.btnExportTxt.addEventListener('click', async () => {
  const content = buildHistoryTxt(history);
  const dateStamp = formatLocalISODate();
  const res = await downloadTextFile(`dinamica-uterina-${dateStamp}.txt`, content, 'text/plain;charset=utf-8');
  if (res?.status === 'shared') {
    showToast('Arquivo TXT compartilhado.');
  } else if (res?.status === 'downloaded') {
    showToast('Exportação TXT iniciada.');
  }
});

els.btnExportCsv.addEventListener('click', async () => {
  const content = buildHistoryCsv(history);
  const dateStamp = formatLocalISODate();
  const res = await downloadTextFile(`dinamica-uterina-${dateStamp}.csv`, content, 'text/csv;charset=utf-8');
  if (res?.status === 'shared') {
    showToast('Arquivo CSV compartilhado.');
  } else if (res?.status === 'downloaded') {
    showToast('Exportação CSV iniciada.');
  }
});

els.btnClearHistory.addEventListener('click', () => {
  openConfirm({
    title: 'Limpar todo o histórico?',
    message: `Isso removerá permanentemente ${history.length} ${history.length === 1 ? 'registro' : 'registros'} deste aparelho.`,
    okText: 'Limpar tudo',
    danger: true,
    onConfirm: () => {
      history = clearHistory();
      isSavedCurrent = false;
      render();
      showToast('Histórico local limpo.');
    },
  });
});

// Modais
els.btnCloseDetail.addEventListener('click', closeDetailModal);
els.detailModal.addEventListener('click', (ev) => {
  if (ev.target === els.detailModal) closeDetailModal();
});

els.btnDetailCopy.addEventListener('click', async () => {
  const entry = history.find((item) => item.id === detailEntryId);
  if (!entry) return;
  const ok = await copyTextToClipboard(formatEvolutionReport(entry, 'full'));
  if (ok) {
    if (detailCopyResetTimerId) clearTimeout(detailCopyResetTimerId);
    els.btnDetailCopy.classList.add('is-copied');
    els.btnDetailCopy.textContent = 'Copiado!';
    showToast('Relatório copiado.');
    detailCopyResetTimerId = setTimeout(() => {
      els.btnDetailCopy.classList.remove('is-copied');
      els.btnDetailCopy.textContent = 'Copiar';
      detailCopyResetTimerId = null;
    }, 2000);
  } else {
    showToast('Falha ao copiar.');
  }
});

els.btnDetailShare.addEventListener('click', async () => {
  const entry = history.find((item) => item.id === detailEntryId);
  if (!entry) return;
  const text = formatEvolutionReport(entry, 'full');
  const res = await shareReport({
    title: entry.patientLabel ? `Dinâmica Uterina — ${entry.patientLabel}` : 'Dinâmica Uterina',
    text,
  });
  if (res.status === 'unsupported') {
    const copied = await copyTextToClipboard(text);
    showToast(copied ? 'Relatório copiado para colar no Notas.' : 'Compartilhamento indisponível.');
  }
});

els.btnDetailDelete.addEventListener('click', () => {
  const entry = history.find((item) => item.id === detailEntryId);
  if (!entry) return;
  openConfirm({
    title: 'Excluir este registro?',
    message: 'Essa ação remove permanentemente esta dinâmica do histórico local.',
    okText: 'Excluir',
    danger: true,
    onConfirm: () => {
      const res = deleteHistoryEntry(entry.id);
      if (res.ok) {
        history = res.history;
        if (state.id === entry.id) {
          isSavedCurrent = false;
        }
        closeDetailModal();
        render();
        showToast('Registro excluído.');
      } else {
        showToast('Não foi possível excluir do armazenamento local.');
      }
    },
  });
});

els.btnConfirmCancel.addEventListener('click', closeConfirm);
els.btnConfirmOk.addEventListener('click', () => {
  const cb = confirmCallback;
  closeConfirm();
  if (typeof cb === 'function') cb();
});
els.confirmModal.addEventListener('click', (ev) => {
  if (ev.target === els.confirmModal) closeConfirm();
});

// Sincronização imediata ao retornar do segundo plano
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.status === 'running') {
    tick();
  }
});

window.addEventListener('pageshow', () => {
  if (state.status === 'running') {
    tick();
  }
});

// ============================================================================
// Service Worker (funcionamento offline na sala de parto)
// ============================================================================
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  let hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    if (!refreshing && state.status === 'idle') {
      refreshing = true;
      window.location.reload();
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        if (reg.active) {
          els.offlineBadge.hidden = false;
        }
        reg.update().catch(() => {});
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') {
              els.offlineBadge.hidden = false;
            }
          });
        });
      })
      .catch(() => {
        // Ignora falha silenciosamente (ex.: contexto não seguro)
      });
  });

  navigator.serviceWorker.ready
    .then(() => {
      els.offlineBadge.hidden = false;
    })
    .catch(() => {});
}

// ============================================================================
// Inicialização & recuperação de sessão em andamento
// ============================================================================
function init() {
  applyTheme(prefs.theme);
  applySoundPref(prefs.soundEnabled);

  const savedActive = loadActiveSession();
  if (savedActive && savedActive.status === 'running') {
    const expiredCheck = checkExpiry(savedActive, Date.now());
    state = expiredCheck.state;
    if (expiredCheck.expired) {
      isSavedCurrent = false;
      persistState();
      showToast('Dinâmica finalizada enquanto o app estava em segundo plano.');
    } else {
      startTickLoop();
      // Em retomada após reload, tenta Wake Lock nativo se suportado;
      // o fallback iOS será reativado automaticamente no primeiro toque (pointerdown).
      wakeLock.acquire();
    }
  } else if (savedActive && savedActive.status === 'finished') {
    state = savedActive;
    isSavedCurrent = history.some((item) => item.id === savedActive.id);
  }

  render();
  registerServiceWorker();
}

init();
