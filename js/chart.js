/**
 * Gráfico clínico de Dinâmica Uterina (Tocograma: Intensidade × Tempo) em SVG puro.
 * 100% local, nítido em telas Retina (iOS) e adaptável ao Modo Claro e Modo Noturno.
 */

import {
  INTENSITY_LABELS,
  INTENSITY_PLUS,
  computeStats,
  formatDurationSec,
  formatIntervalSec,
  formatOffsetMMSS,
} from './timer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const INTENSITY_LEVEL = {
  fraca: 1,
  moderada: 2,
  forte: 3,
};

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

function chooseTickStep(totalSec) {
  const steps = [2, 5, 10, 15, 30, 60, 120, 180, 300, 600, 900];
  for (const step of steps) {
    if (totalSec / step <= 6) {
      return step;
    }
  }
  return Math.ceil(totalSec / 5);
}

function resolveTimelineTotalSec(session, stats, now = Date.now()) {
  const configuredSec = Math.max(5, Math.round((session?.durationMs || 600000) / 1000));
  let baseSec = session?.endedEarly ? Math.max(5, stats.observedSec) : configuredSec;

  for (const c of session?.contractions || []) {
    const endOff =
      typeof c.endOffsetSec === 'number' && Number.isFinite(c.endOffsetSec)
        ? c.endOffsetSec
        : (c.offsetSec || 0) + (c.durationSec || 1);
    if (endOff > baseSec) baseSec = endOff;
  }

  if (session?.status === 'running' && session.activeContraction && session.sessionStartTs !== null) {
    const activeEnd = Math.max(0, Math.floor((now - session.sessionStartTs) / 1000));
    if (activeEnd > baseSec) baseSec = activeEnd;
  }

  return baseSec;
}

function getWaveColors(intensity) {
  if (intensity === 'fraca') {
    return {
      stroke: 'var(--fraca-solid)',
      fill: 'var(--fraca-bg)',
      ink: 'var(--fraca-ink)',
      dashed: false,
    };
  }
  if (intensity === 'moderada') {
    return {
      stroke: 'var(--mod-solid)',
      fill: 'var(--mod-bg)',
      ink: 'var(--mod-ink)',
      dashed: false,
    };
  }
  if (intensity === 'forte') {
    return {
      stroke: 'var(--forte-solid)',
      fill: 'var(--forte-bg)',
      ink: 'var(--forte-ink)',
      dashed: false,
    };
  }
  return {
    stroke: 'var(--ink-muted)',
    fill: 'var(--surface-subtle)',
    ink: 'var(--ink-secondary)',
    dashed: true,
  };
}

/**
 * Constrói curva fisiológica suave de contração uterina (metrossístole em sino)
 * saindo do tônus basal, atingindo o pico (ácme) e retornando ao basal.
 */
function buildBellWavePath(xStart, xEnd, yBase, yPeak, closeArea = false) {
  const w = Math.max(2, xEnd - xStart);
  const xMid = (xStart + xEnd) / 2;
  const c1x = xStart + w * 0.22;
  const c2x = xMid - w * 0.18;
  const c3x = xMid + w * 0.18;
  const c4x = xEnd - w * 0.22;

  const d = [
    `M ${xStart.toFixed(2)} ${yBase.toFixed(2)}`,
    `C ${c1x.toFixed(2)} ${yBase.toFixed(2)}, ${c2x.toFixed(2)} ${yPeak.toFixed(2)}, ${xMid.toFixed(2)} ${yPeak.toFixed(2)}`,
    `C ${c3x.toFixed(2)} ${yPeak.toFixed(2)}, ${c4x.toFixed(2)} ${yBase.toFixed(2)}, ${xEnd.toFixed(2)} ${yBase.toFixed(2)}`,
  ];
  if (closeArea) {
    d.push('Z');
  }
  return d.join(' ');
}

function formatContractionCaption(c) {
  const endOff =
    typeof c.endOffsetSec === 'number' && Number.isFinite(c.endOffsetSec)
      ? c.endOffsetSec
      : c.offsetSec + c.durationSec;
  const intText = c.intensity
    ? `${INTENSITY_LABELS[c.intensity]} (${INTENSITY_PLUS[c.intensity]})`
    : 'Sem intensidade';
  const parts = [
    c.isLive ? `Contração #${c.index} (em andamento)` : `Contração #${c.index}`,
    `${formatOffsetMMSS(c.offsetSec)}–${formatOffsetMMSS(endOff)} (${formatDurationSec(c.durationSec)})`,
    intText,
  ];
  if (c.intervalSec !== null && c.intervalSec !== undefined) {
    parts.push(`Int. ${formatIntervalSec(c.intervalSec)}`);
  }
  if (c.restSec !== null && c.restSec !== undefined) {
    parts.push(`Repouso ${formatIntervalSec(c.restSec)}`);
  }
  return parts.join(' · ');
}

function collectPlotItems(session, now = Date.now()) {
  const items = (session?.contractions || []).map((c) => ({ ...c, isLive: false }));

  if (
    session?.status === 'running' &&
    session.activeContraction &&
    typeof session.sessionStartTs === 'number'
  ) {
    const rawOffset = Math.max(
      0,
      Math.floor((session.activeContraction.startTs - session.sessionStartTs) / 1000)
    );
    const prev = items.length > 0 ? items[items.length - 1] : null;
    const prevEnd = prev
      ? (typeof prev.endOffsetSec === 'number' ? prev.endOffsetSec : prev.offsetSec + prev.durationSec)
      : 0;
    const offsetSec = prev ? Math.max(rawOffset, prevEnd) : rawOffset;
    const durationSec = Math.max(
      1,
      Math.floor(Math.max(0, now - session.activeContraction.startTs) / 1000)
    );
    items.push({
      id: session.activeContraction.id || 'live_active',
      index: items.length + 1,
      offsetSec,
      endOffsetSec: offsetSec + durationSec,
      durationSec,
      intervalSec: prev ? Math.max(1, offsetSec - prev.offsetSec) : null,
      restSec: prev ? Math.max(0, offsetSec - prevEnd) : null,
      intensity: session.activeContraction.intensity || null,
      isLive: true,
    });
  }

  return items;
}

/**
 * Renderiza o gráfico completo e interativo (Intensidade × Tempo) em um container DOM.
 */
export function renderContractionChart(container, session, { now = Date.now(), selectedId = null, onSelect = null } = {}) {
  if (!container) return;

  const stats = computeStats(session);
  const totalSec = resolveTimelineTotalSec(session, stats, now);
  const items = collectPlotItems(session, now);

  const activeSelection =
    (selectedId && items.find((c) => c.id === selectedId)) ||
    (items.length > 0 ? items[items.length - 1] : null);

  const W = 380;
  const H = 172;
  const padLeft = 48;
  const padRight = 14;
  const padTop = 20;
  const padBottom = 28;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBottom;
  const yBase = padTop + plotH;

  const levelToY = (lvl) => yBase - (lvl / 3) * plotH;
  const secToX = (sec) => padLeft + Math.min(1, Math.max(0, sec / totalSec)) * plotW;

  const svg = createSvgEl('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'tocogram-svg',
    role: 'img',
    'aria-label': `Gráfico de contrações: intensidade pelo tempo (${items.length} ${items.length === 1 ? 'contração' : 'contrações'})`,
  });

  // Linhas horizontais de referência (Basal, Fraca +, Mod. ++, Forte +++)
  const yBands = [
    { level: 3, label: 'Forte', sub: '+++' },
    { level: 2, label: 'Mod.', sub: '++' },
    { level: 1, label: 'Fraca', sub: '+' },
    { level: 0, label: 'Basal', sub: '' },
  ];

  for (const band of yBands) {
    const y = levelToY(band.level);
    const line = createSvgEl('line', {
      x1: padLeft,
      y1: y.toFixed(1),
      x2: W - padRight,
      y2: y.toFixed(1),
      class: band.level === 0 ? 'toco-axis-line' : 'toco-grid-line',
    });
    svg.appendChild(line);

    const lbl = createSvgEl('text', {
      x: padLeft - 6,
      y: (y + 3.5).toFixed(1),
      'text-anchor': 'end',
      class: 'toco-y-label',
    });
    lbl.textContent = band.sub ? `${band.label} ${band.sub}` : band.label;
    svg.appendChild(lbl);
  }

  // Marcas de tempo no eixo X
  const step = chooseTickStep(totalSec);
  const ticks = [];
  for (let t = 0; t <= totalSec; t += step) {
    ticks.push(t);
  }
  if (ticks[ticks.length - 1] !== totalSec) {
    if (totalSec - ticks[ticks.length - 1] < step * 0.45 && ticks.length > 1) {
      ticks[ticks.length - 1] = totalSec;
    } else {
      ticks.push(totalSec);
    }
  }

  for (let i = 0; i < ticks.length; i += 1) {
    const t = ticks[i];
    const x = secToX(t);

    svg.appendChild(
      createSvgEl('line', {
        x1: x.toFixed(1),
        y1: padTop,
        x2: x.toFixed(1),
        y2: (yBase + 4).toFixed(1),
        class: i === 0 ? 'toco-axis-line' : 'toco-vgrid-line',
      })
    );

    const anchor = i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle';
    const lx = i === 0 ? x - 2 : i === ticks.length - 1 ? x + 2 : x;
    const tx = createSvgEl('text', {
      x: lx.toFixed(1),
      y: H - 7,
      'text-anchor': anchor,
      class: 'toco-x-label',
    });
    tx.textContent = formatOffsetMMSS(t);
    svg.appendChild(tx);
  }

  // Cursor de tempo atual durante sessão em andamento
  if (session?.status === 'running' && typeof session.sessionStartTs === 'number') {
    const elapsedSec = Math.max(0, Math.min(totalSec, (now - session.sessionStartTs) / 1000));
    const xNow = secToX(elapsedSec);
    svg.appendChild(
      createSvgEl('line', {
        x1: xNow.toFixed(1),
        y1: padTop - 4,
        x2: xNow.toFixed(1),
        y2: yBase.toFixed(1),
        class: 'toco-now-line',
      })
    );
  }

  // Estado vazio sobre o gráfico
  if (items.length === 0) {
    const emptyTxt = createSvgEl('text', {
      x: (padLeft + plotW / 2).toFixed(1),
      y: (padTop + plotH / 2 + 4).toFixed(1),
      'text-anchor': 'middle',
      class: 'toco-empty-label',
    });
    emptyTxt.textContent =
      session?.status === 'running'
        ? 'Aguardando registro da 1ª contração…'
        : 'Sem contrações registradas no período';
    svg.appendChild(emptyTxt);
  }

  // Curvas das contrações
  const minWavePx = 11;
  const captionEl = document.createElement('div');
  captionEl.className = 'tocogram-caption';

  for (const c of items) {
    const level = c.intensity ? INTENSITY_LEVEL[c.intensity] || 1.5 : 1.5;
    const yPeak = levelToY(level);
    const endOff =
      typeof c.endOffsetSec === 'number' && Number.isFinite(c.endOffsetSec)
        ? c.endOffsetSec
        : c.offsetSec + c.durationSec;

    let xStart = secToX(c.offsetSec);
    let xEnd = secToX(endOff);
    if (xEnd - xStart < minWavePx) {
      const mid = (xStart + xEnd) / 2;
      xStart = Math.max(padLeft, mid - minWavePx / 2);
      xEnd = Math.min(W - padRight, xStart + minWavePx);
      xStart = Math.max(padLeft, xEnd - minWavePx);
    }
    const xMid = (xStart + xEnd) / 2;
    const colors = getWaveColors(c.intensity);
    const isSelected = activeSelection && activeSelection.id === c.id;

    const group = createSvgEl('g', {
      class: `toco-wave-group${isSelected ? ' is-selected' : ''}${c.isLive ? ' is-live' : ''}`,
      tabindex: '0',
      role: 'button',
      'aria-label': formatContractionCaption(c),
    });

    const areaPath = createSvgEl('path', {
      d: buildBellWavePath(xStart, xEnd, yBase, yPeak, true),
      fill: colors.fill,
      class: 'toco-wave-area',
    });

    const strokePath = createSvgEl('path', {
      d: buildBellWavePath(xStart, xEnd, yBase, yPeak, false),
      fill: 'none',
      stroke: colors.stroke,
      'stroke-width': isSelected ? '2.8' : '2.1',
      'stroke-linecap': 'round',
      'stroke-dasharray': colors.dashed ? '4 3' : null,
      class: 'toco-wave-stroke',
    });

    const peakDot = createSvgEl('circle', {
      cx: xMid.toFixed(2),
      cy: yPeak.toFixed(2),
      r: isSelected || c.isLive ? '4' : '3',
      fill: colors.stroke,
      class: c.isLive ? 'toco-peak-dot is-pulsing' : 'toco-peak-dot',
    });

    const tag = createSvgEl('text', {
      x: xMid.toFixed(2),
      y: Math.max(11, yPeak - 7).toFixed(2),
      'text-anchor': 'middle',
      fill: colors.ink,
      class: 'toco-peak-label',
    });
    tag.textContent = `#${c.index}`;

    // Área de toque invisível ampliada para facilitar seleção no celular
    const hitWidth = Math.max(24, xEnd - xStart + 8);
    const hitRect = createSvgEl('rect', {
      x: (xMid - hitWidth / 2).toFixed(1),
      y: padTop - 8,
      width: hitWidth.toFixed(1),
      height: plotH + 12,
      fill: 'transparent',
    });

    const selectHandler = (ev) => {
      ev.stopPropagation();
      if (typeof onSelect === 'function') {
        onSelect(c.id);
      } else {
        renderContractionChart(container, session, { now, selectedId: c.id, onSelect });
      }
    };

    group.addEventListener('click', selectHandler);
    group.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        selectHandler(ev);
      }
    });

    group.appendChild(areaPath);
    group.appendChild(strokePath);
    group.appendChild(peakDot);
    group.appendChild(tag);
    group.appendChild(hitRect);
    svg.appendChild(group);
  }

  if (activeSelection) {
    captionEl.textContent = formatContractionCaption(activeSelection);
  } else {
    captionEl.textContent = 'Eixo X: tempo da avaliação · Eixo Y: intensidade (+ / ++ / +++)';
  }

  container.innerHTML = '';
  container.appendChild(svg);
  container.appendChild(captionEl);
}

/**
 * Gera um mini-tocograma SVG compacto para incorporar em cada card da lista de Histórico.
 */
export function createMiniContractionChart(session) {
  const stats = computeStats(session);
  const totalSec = resolveTimelineTotalSec(session, stats);
  const items = session?.contractions || [];

  const W = 320;
  const H = 48;
  const padX = 4;
  const padTop = 6;
  const padBottom = 13;
  const plotW = W - padX * 2;
  const plotH = H - padTop - padBottom;
  const yBase = padTop + plotH;

  const levelToY = (lvl) => yBase - (lvl / 3) * plotH;
  const secToX = (sec) => padX + Math.min(1, Math.max(0, sec / totalSec)) * plotW;

  const wrap = document.createElement('div');
  wrap.className = 'mini-tocogram';
  wrap.setAttribute('aria-hidden', 'true');

  const svg = createSvgEl('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'mini-tocogram-svg',
  });

  for (const lvl of [1, 2, 3]) {
    const y = levelToY(lvl);
    svg.appendChild(
      createSvgEl('line', {
        x1: padX,
        y1: y.toFixed(1),
        x2: W - padX,
        y2: y.toFixed(1),
        class: 'toco-grid-line',
      })
    );
  }

  svg.appendChild(
    createSvgEl('line', {
      x1: padX,
      y1: yBase.toFixed(1),
      x2: W - padX,
      y2: yBase.toFixed(1),
      class: 'toco-axis-line',
    })
  );

  const minWavePx = 8;
  for (const c of items) {
    const level = c.intensity ? INTENSITY_LEVEL[c.intensity] || 1.5 : 1.5;
    const yPeak = levelToY(level);
    const endOff =
      typeof c.endOffsetSec === 'number' && Number.isFinite(c.endOffsetSec)
        ? c.endOffsetSec
        : c.offsetSec + c.durationSec;

    let xStart = secToX(c.offsetSec);
    let xEnd = secToX(endOff);
    if (xEnd - xStart < minWavePx) {
      const mid = (xStart + xEnd) / 2;
      xStart = Math.max(padX, mid - minWavePx / 2);
      xEnd = Math.min(W - padX, xStart + minWavePx);
      xStart = Math.max(padX, xEnd - minWavePx);
    }
    const colors = getWaveColors(c.intensity);

    svg.appendChild(
      createSvgEl('path', {
        d: buildBellWavePath(xStart, xEnd, yBase, yPeak, true),
        fill: colors.fill,
      })
    );
    svg.appendChild(
      createSvgEl('path', {
        d: buildBellWavePath(xStart, xEnd, yBase, yPeak, false),
        fill: 'none',
        stroke: colors.stroke,
        'stroke-width': '1.9',
        'stroke-linecap': 'round',
        'stroke-dasharray': colors.dashed ? '3 2' : null,
      })
    );
  }

  const startLbl = createSvgEl('text', {
    x: padX,
    y: H - 2,
    'text-anchor': 'start',
    class: 'mini-toco-label',
  });
  startLbl.textContent = '00:00';
  svg.appendChild(startLbl);

  const endLbl = createSvgEl('text', {
    x: W - padX,
    y: H - 2,
    'text-anchor': 'end',
    class: 'mini-toco-label',
  });
  endLbl.textContent = formatOffsetMMSS(totalSec);
  svg.appendChild(endLbl);

  wrap.appendChild(svg);
  return wrap;
}
