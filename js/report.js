/**
 * Formatação do relatório obstétrico de Dinâmica Uterina para evolução,
 * cópia em um toque e compartilhamento nativo (app Notas no iOS via navigator.share).
 *
 * Adota o consenso obstétrico:
 * - Intervalo: início de uma contração ao início da seguinte (ciclo contrátil).
 * - Repouso: término de uma contração ao início da seguinte (relaxamento uterino).
 */

import {
  INTENSITY_LABELS,
  computeStats,
  formatDurationSec,
  formatIntervalSec,
  formatOffsetMMSS,
} from './timer.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatLocalDate(ts) {
  const d = new Date(ts);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function formatLocalTime(ts) {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatLocalISODate(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function durationLabel(session, stats) {
  const totalSec = Math.round((session.durationMs || 600000) / 1000);
  const mins = Math.round(totalSec / 60);
  if (session.endedEarly && session.sessionStartTs !== null && session.sessionEndTs !== null) {
    return `encerrada em ${formatOffsetMMSS(stats.observedSec)}`;
  }
  if (totalSec % 60 === 0) {
    return `${mins} min`;
  }
  return `${formatOffsetMMSS(totalSec)}`;
}

function formatWindowMinutes(session) {
  const totalSec = Math.round((session.durationMs || 600000) / 1000);
  if (totalSec % 60 === 0) {
    return `${Math.round(totalSec / 60)}'`;
  }
  return `${totalSec}s`;
}

export function formatEvolutionReport(session, mode = 'full') {
  const startTs = session.sessionStartTs ?? Date.now();
  const endTs = session.sessionEndTs ?? startTs + (session.durationMs || 600000);
  const stats = computeStats(session);
  const isPartial = Boolean(session.endedEarly);
  const obsLabel = formatOffsetMMSS(stats.observedSec);
  const windowLabel = formatWindowMinutes(session);
  const dateStr = formatLocalDate(startTs);
  const startTime = formatLocalTime(startTs);
  const endTime = formatLocalTime(endTs);
  const patient = (session.patientLabel || '').trim();
  const notes = (session.notes || '').trim();
  const contractions = session.contractions || [];

  if (mode === 'short') {
    const scopeText = isPartial ? `parcial ${obsLabel}` : durationLabel(session, stats);
    const header = `DU (${scopeText}, ${startTime}${patient ? ` — ${patient}` : ''}):`;
    if (stats.count === 0) {
      const zeroText = isPartial ? `Ausente em ${obsLabel}.` : `0/${windowLabel} — Ausente.`;
      return `${header} ${zeroText}${notes ? ` Obs.: ${notes}` : ''}`;
    }
    const freqText = isPartial ? `${stats.count} em ${obsLabel}` : `${stats.count}/${windowLabel}`;
    const listDurations = contractions.map((c) => `${c.durationSec}"`).join(', ');
    const durPart =
      stats.count === 1
        ? `${listDurations}`
        : `${listDurations} (média ${stats.avgDurationSec}")`;
    const restShort =
      stats.avgRestSec !== null ? ` (repouso ${formatIntervalSec(stats.avgRestSec)})` : '';
    const intPart =
      stats.avgIntervalSec !== null
        ? ` | Int. médio (início–início): ${formatIntervalSec(stats.avgIntervalSec)}${restShort}`
        : '';
    return `${header} ${freqText} — ${durPart}${intPart} | ${stats.intensitySummary}.${notes ? ` Obs.: ${notes}` : ''}`;
  }

  // Modo completo para evolução em prontuário / Notas
  const lines = [];
  lines.push(`DINÂMICA UTERINA (${durationLabel(session, stats)})`);
  lines.push(`Data/Hora: ${dateStr} ${startTime} – ${endTime}`);
  if (patient) {
    lines.push(`Identificação: ${patient}`);
  }
  lines.push('');

  if (stats.count === 0) {
    if (isPartial) {
      lines.push(
        `Resumo: DU ausente em ${obsLabel} observados (nenhuma contração registrada no período parcial).`
      );
    } else {
      lines.push(
        `Resumo: DU 0/${windowLabel} — Ausente (nenhuma contração registrada no período).`
      );
    }
    if (notes) {
      lines.push('');
      lines.push(`Observações: ${notes}`);
    }
    lines.push('');
    lines.push(
      isPartial
        ? `Evolução: Avaliação parcial de dinâmica uterina (${obsLabel}), sem contrações palpáveis/registradas no período.`
        : `Evolução: DU 0/${windowLabel}, sem contrações palpáveis/registradas no período avaliado.`
    );
    return lines.join('\n');
  }

  const durText =
    stats.count === 1 || stats.minDurationSec === stats.maxDurationSec
      ? `${stats.avgDurationSec}s`
      : `${stats.minDurationSec}–${stats.maxDurationSec}s (média ${stats.avgDurationSec}s)`;

  const restSummaryPart =
    stats.avgRestSec !== null ? ` | Repouso médio: ${formatIntervalSec(stats.avgRestSec)}` : '';

  const intSummaryPart =
    stats.avgIntervalSec !== null
      ? ` | Intervalo médio (início–início): ${formatIntervalSec(stats.avgIntervalSec)}${restSummaryPart}`
      : ' | Intervalo: — (1 contração)';

  const summaryPrefix = isPartial
    ? `Resumo: DU parcial (${stats.count} em ${obsLabel})`
    : `Resumo: DU ${stats.count}/${windowLabel}`;

  lines.push(
    `${summaryPrefix} — Duração: ${durText}${intSummaryPart} | Intensidade: ${stats.intensitySummary}`
  );
  lines.push('');
  lines.push('Registro sequencial:');
  for (const c of contractions) {
    const labelInt = c.intensity ? INTENSITY_LABELS[c.intensity] : 'Não informada';
    const endOffset =
      typeof c.endOffsetSec === 'number' && Number.isFinite(c.endOffsetSec)
        ? c.endOffsetSec
        : c.offsetSec + c.durationSec;
    const periodStr = `${formatOffsetMMSS(c.offsetSec)}–${formatOffsetMMSS(endOffset)}`;
    const intervalDetail =
      c.intervalSec !== null
        ? c.restSec !== null && c.restSec !== undefined
          ? `Intervalo: ${formatIntervalSec(c.intervalSec)} (repouso ${formatIntervalSec(c.restSec)})`
          : `Intervalo: ${formatIntervalSec(c.intervalSec)}`
        : null;

    const parts = [
      `${c.index}. ${formatDurationSec(c.durationSec)}`,
      intervalDetail,
      `Período: ${periodStr}`,
      `Intensidade: ${labelInt}`,
    ].filter(Boolean);
    lines.push(parts.join(' | '));
  }

  if (notes) {
    lines.push('');
    lines.push(`Observações: ${notes}`);
  }

  lines.push('');
  const evoRest =
    stats.avgRestSec !== null ? `, repouso médio de ${formatIntervalSec(stats.avgRestSec)}` : '';
  const evoInterval =
    stats.avgIntervalSec !== null
      ? `, intervalo médio início–início de ${formatIntervalSec(stats.avgIntervalSec)}${evoRest}`
      : '';
  const evoVerb = stats.count === 1 ? 'contração de' : 'contrações com duração média de';
  if (isPartial) {
    lines.push(
      `Evolução: Avaliação parcial de dinâmica uterina (${obsLabel}): ${stats.count} ${evoVerb} ${stats.avgDurationSec}s${evoInterval}, intensidade ${stats.intensitySummary.toLowerCase()}.`
    );
  } else {
    lines.push(
      `Evolução: DU ${stats.count}/${windowLabel} (${stats.count} ${evoVerb} ${stats.avgDurationSec}s${evoInterval}, intensidade ${stats.intensitySummary.toLowerCase()}).`
    );
  }

  return lines.join('\n');
}

export async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Cai para fallback de textarea (Safari HTTP ou restrição momentânea)
    }
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function shareReport({ title, text }) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return { status: 'unsupported' };
  }
  try {
    await navigator.share({ title, text });
    return { status: 'shared' };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    return { status: 'unsupported' };
  }
}
