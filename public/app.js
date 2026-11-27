'use strict';

const STORAGE_KEY = 'hoe_selected_subqueues_v2';
const LEGACY_STORAGE_KEY = 'hoe_selected_subqueue';

function loadSavedQueues() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) return [legacy];
  } catch {
    // Ignore storage parse errors
  }
  return null;
}

const initialSaved = loadSavedQueues();

const state = {
  schedule: null,
  hasUserSelection: Boolean(initialSaved),
  selectedQueues: initialSaved || ['1.1'],
  focusedQueue: (initialSaved && initialSaved[0]) || '1.1',
  selectedDate: null,
};

const els = {
  headerDot: document.getElementById('headerDot'),
  refreshBtn: document.getElementById('refreshBtn'),
  syncStatus: document.getElementById('syncStatus'),
  clockNow: document.getElementById('clockNow'),
  alertBanner: document.getElementById('alertBanner'),
  selectedQueuesLabel: document.getElementById('selectedQueuesLabel'),
  resetQueuesBtn: document.getElementById('resetQueuesBtn'),
  queueGrid: document.getElementById('queueGrid'),
  statusGrid: document.getElementById('statusGrid'),
  dayTabs: document.getElementById('dayTabs'),
  activeQueueTabs: document.getElementById('activeQueueTabs'),
  daySummary: document.getElementById('daySummary'),
  hourBlocksGrid: document.getElementById('hourBlocksGrid'),
  compareSection: document.getElementById('compareSection'),
  compareRows: document.getElementById('compareRows'),
  compareDiff: document.getElementById('compareDiff'),
  chronologyList: document.getElementById('chronologyList'),
  totalOnBadge: document.getElementById('totalOnBadge'),
  totalOffBadge: document.getElementById('totalOffBadge'),
  matrixDateLabel: document.getElementById('matrixDateLabel'),
  matrixTable: document.getElementById('matrixTable'),
};

function formatLocalIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return formatLocalIsoDate(dt);
}

function formatDurationMinutes(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h} год ${m} хв`;
  if (h > 0) return `${h} год`;
  return `${m} хв`;
}

function formatCountdown(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':');
}

function showAlert(msg) {
  if (!msg) {
    els.alertBanner.classList.add('hidden');
    els.alertBanner.textContent = '';
    return;
  }
  els.alertBanner.textContent = msg;
  els.alertBanner.classList.remove('hidden');
}

function saveQueues() {
  state.hasUserSelection = true;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.selectedQueues));
}

function resetToDefaultQueues() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(LEGACY_STORAGE_KEY);
  state.hasUserSelection = false;
  const defaults = state.schedule?.defaultQueues;
  if (Array.isArray(defaults) && defaults.length > 0) {
    state.selectedQueues = [...defaults];
    state.focusedQueue = defaults[0];
  } else {
    state.selectedQueues = ['1.1'];
    state.focusedQueue = '1.1';
  }
  renderAll();
}

function toggleQueue(queueId) {
  const idx = state.selectedQueues.indexOf(queueId);
  if (idx !== -1) {
    if (state.selectedQueues.length === 1) return;
    state.selectedQueues.splice(idx, 1);
    if (state.focusedQueue === queueId) {
      state.focusedQueue = state.selectedQueues[0];
    }
  } else {
    state.selectedQueues.push(queueId);
    state.selectedQueues.sort();
    state.focusedQueue = queueId;
  }
  saveQueues();
  renderAll();
}

function focusQueue(queueId) {
  if (!state.selectedQueues.includes(queueId)) {
    state.selectedQueues = [queueId];
    saveQueues();
  }
  state.focusedQueue = queueId;
  renderAll();
}

function selectDate(isoDate) {
  state.selectedDate = isoDate;
  renderAll();
}

function renderQueueButtons() {
  const subqueues = state.schedule?.subqueues || [
    '1.1', '1.2', '2.1', '2.2', '3.1', '3.2',
    '4.1', '4.2', '5.1', '5.2', '6.1', '6.2',
  ];

  state.selectedQueues = state.selectedQueues.filter((q) => subqueues.includes(q));
  if (state.selectedQueues.length === 0) {
    state.selectedQueues = [subqueues[0]];
  }
  if (!state.selectedQueues.includes(state.focusedQueue)) {
    state.focusedQueue = state.selectedQueues[0];
  }

  const defaults = state.schedule?.defaultQueues || [];
  const isAuto = !state.hasUserSelection && defaults.length > 0;

  if (els.selectedQueuesLabel) {
    els.selectedQueuesLabel.textContent = `Обрано: ${state.selectedQueues.join(', ')}${isAuto ? ' (за адресою)' : ''}`;
  }
  if (els.resetQueuesBtn) {
    els.resetQueuesBtn.classList.toggle('hidden', !(state.hasUserSelection && defaults.length > 0));
  }

  els.queueGrid.innerHTML = '';
  for (const sq of subqueues) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `queue-btn${state.selectedQueues.includes(sq) ? ' active' : ''}`;
    btn.textContent = sq;
    btn.addEventListener('click', () => toggleQueue(sq));
    els.queueGrid.appendChild(btn);
  }
}

function renderDayTabs() {
  const days = state.schedule?.days || [];
  const todayIso = formatLocalIsoDate(new Date());
  const tomorrowIso = addDaysIso(todayIso, 1);

  if (!state.selectedDate || !days.some((d) => d.date === state.selectedDate)) {
    const todayMatch = days.find((d) => d.date === todayIso);
    const futureMatch = days.find((d) => d.date >= todayIso);
    state.selectedDate = (todayMatch || futureMatch || days[days.length - 1])?.date || null;
  }

  els.dayTabs.innerHTML = '';
  for (const day of days) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `day-tab${day.date === state.selectedDate ? ' active' : ''}`;

    let label = day.dateDisplay;
    if (day.date === todayIso) label += ' (Сьогодні)';
    else if (day.date === tomorrowIso) label += ' (Завтра)';

    btn.textContent = label;

    if (day.updatedAtText) {
      const badge = document.createElement('span');
      badge.className = 'day-badge';
      badge.textContent = `оновл. ${day.updatedAtText}`;
      btn.appendChild(badge);
    }

    btn.addEventListener('click', () => selectDate(day.date));
    els.dayTabs.appendChild(btn);
  }
}

function renderActiveQueueTabs() {
  els.activeQueueTabs.innerHTML = '';
  if (state.selectedQueues.length <= 1) return;

  for (const sq of state.selectedQueues) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `day-tab${sq === state.focusedQueue ? ' active' : ''}`;
    btn.textContent = `Підчерга ${sq}`;
    btn.addEventListener('click', () => {
      state.focusedQueue = sq;
      renderAll();
    });
    els.activeQueueTabs.appendChild(btn);
  }
}

function buildContinuousSegments(queueId) {
  const days = state.schedule?.days || [];
  const segments = [];

  for (const day of days) {
    const q = day.queues[queueId];
    if (!q) continue;

    const [y, m, d] = day.date.split('-').map(Number);
    const dayStartMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();

    const daySegs = [
      ...q.on.map((iv) => ({ ...iv, isOn: true })),
      ...q.off.map((iv) => ({ ...iv, isOn: false })),
    ].sort((a, b) => a.startMin - b.startMin);

    for (const seg of daySegs) {
      const startMs = dayStartMs + seg.startMin * 60000;
      const endMs = dayStartMs + seg.endMin * 60000;
      const prev = segments[segments.length - 1];

      if (prev && prev.isOn === seg.isOn && prev.endMs === startMs) {
        prev.endMs = endMs;
      } else {
        segments.push({ startMs, endMs, isOn: seg.isOn });
      }
    }
  }

  return segments;
}

function formatTimeFromMs(ms) {
  const dt = new Date(ms);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildStatusCardElement(queueId, nowMs) {
  const segments = buildContinuousSegments(queueId);
  const current = segments.find((seg) => nowMs >= seg.startMs && nowMs < seg.endMs);

  const card = document.createElement('div');
  card.className = 'card status-card';

  const main = document.createElement('div');
  main.className = 'status-main';

  const badge = document.createElement('div');
  badge.className = 'status-badge';

  const headline = document.createElement('h2');
  headline.className = 'status-headline';

  const subtext = document.createElement('p');
  subtext.className = 'status-subtext';

  const countdownBox = document.createElement('div');
  countdownBox.className = 'countdown-box';

  const cLabel = document.createElement('div');
  cLabel.className = 'countdown-label';

  const cTimer = document.createElement('div');
  cTimer.className = 'countdown-timer';

  const cNext = document.createElement('div');
  cNext.className = 'countdown-next';

  if (!current) {
    badge.textContent = `Підчерга ${queueId}`;
    headline.textContent = 'Немає графіка на поточний час';
    subtext.textContent = 'Оберіть доступний день нижче.';
    cLabel.textContent = 'Статус';
    cTimer.textContent = '--:--:--';
  } else {
    const currentIdx = segments.indexOf(current);
    const nextSeg = segments[currentIdx + 1] || null;
    const remainingSec = (current.endMs - nowMs) / 1000;
    const endTimeStr = formatTimeFromMs(current.endMs);

    if (current.isOn) {
      card.classList.add('is-on');
      badge.textContent = `Підчерга ${queueId} · Світло є`;
      headline.textContent = 'Електроенергія є';
      subtext.textContent = nextSeg
        ? `Вимкнуть о ${endTimeStr}`
        : `Світло буде щонайменше до ${endTimeStr}`;
      cLabel.textContent = nextSeg ? 'До відключення' : 'До кінця графіка';
    } else {
      card.classList.add('is-off');
      badge.textContent = `Підчерга ${queueId} · Відключення`;
      headline.textContent = 'Світла немає';
      subtext.textContent = nextSeg
        ? `Увімкнуть о ${endTimeStr}`
        : `Відключення до ${endTimeStr}`;
      cLabel.textContent = 'До увімкнення';
    }

    cTimer.textContent = formatCountdown(remainingSec);

    if (nextSeg) {
      const nextDuration = Math.round((nextSeg.endMs - nextSeg.startMs) / 60000);
      const nextStartStr = formatTimeFromMs(nextSeg.startMs);
      const nextEndStr = formatTimeFromMs(nextSeg.endMs);
      cNext.textContent = nextSeg.isOn
        ? `Далі світло: ${nextStartStr}–${nextEndStr} (${formatDurationMinutes(nextDuration)})`
        : `Далі без світла: ${nextStartStr}–${nextEndStr} (${formatDurationMinutes(nextDuration)})`;
    } else {
      cNext.textContent = 'Графік на наступну добу ще не опублікований';
    }
  }

  main.appendChild(badge);
  main.appendChild(headline);
  main.appendChild(subtext);

  countdownBox.appendChild(cLabel);
  countdownBox.appendChild(cTimer);
  countdownBox.appendChild(cNext);

  card.appendChild(main);
  card.appendChild(countdownBox);

  return { card, isOn: current ? current.isOn : null, endMs: current ? current.endMs : null };
}

function updateDocumentTitle(statuses, nowMs) {
  if (!statuses.length) return;
  const parts = statuses.map((s) => {
    const icon = s.isOn === true ? '🟢' : s.isOn === false ? '🔴' : '⚪';
    return `${icon}${s.queueId}`;
  });
  const soonestEnd = statuses
    .map((s) => s.endMs)
    .filter((ms) => typeof ms === 'number' && ms > nowMs)
    .sort((a, b) => a - b)[0];

  if (soonestEnd) {
    const minsLeft = Math.max(0, Math.ceil((soonestEnd - nowMs) / 60000));
    const h = Math.floor(minsLeft / 60);
    const m = minsLeft % 60;
    const shortTimer = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    document.title = `${parts.join(' ')} · ${shortTimer} | Світло`;
  } else {
    document.title = `${parts.join(' ')} | Графік світла`;
  }
}

function renderLiveStatus() {
  const now = new Date();
  const nowMs = now.getTime();
  els.clockNow.textContent = `Зараз: ${now.toLocaleTimeString('uk-UA')}`;

  if (!state.schedule?.days?.length) return;

  els.statusGrid.innerHTML = '';
  let anyOn = false;
  let anyOff = false;
  const statuses = [];

  for (const sq of state.selectedQueues) {
    const { card, isOn, endMs } = buildStatusCardElement(sq, nowMs);
    if (isOn === true) anyOn = true;
    if (isOn === false) anyOff = true;
    statuses.push({ queueId: sq, isOn, endMs });
    els.statusGrid.appendChild(card);
  }

  updateDocumentTitle(statuses, nowMs);

  els.headerDot.classList.remove('is-on', 'is-off');
  if (anyOn) els.headerDot.classList.add('is-on');
  else if (anyOff) els.headerDot.classList.add('is-off');
}

function renderDaySchedule() {
  const day = state.schedule?.days?.find((d) => d.date === state.selectedDate);
  if (!day) return;

  const q = day.queues[state.focusedQueue];
  if (!q) return;

  const totalOffMin = q.off.reduce((acc, iv) => acc + (iv.endMin - iv.startMin), 0);
  const totalOnMin = 1440 - totalOffMin;

  els.totalOnBadge.textContent = `Світло: ${formatDurationMinutes(totalOnMin)}`;
  els.totalOffBadge.textContent = `Без світла: ${formatDurationMinutes(totalOffMin)}`;
  els.daySummary.textContent = `Підчерга ${state.focusedQueue} · зі світлом ${formatDurationMinutes(totalOnMin)} / без світла ${formatDurationMinutes(totalOffMin)}`;

  const now = new Date();
  const todayIso = formatLocalIsoDate(now);
  const isToday = day.date === todayIso;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const currentHour = now.getHours();

  // 24-hour readable block grid (with explicit hour numbers)
  els.hourBlocksGrid.innerHTML = '';
  for (let h = 0; h < 24; h++) {
    const hourStart = h * 60;
    const hourEnd = (h + 1) * 60;
    const isOff = q.off.some((iv) => iv.startMin < hourEnd && iv.endMin > hourStart);
    const isNow = isToday && h === currentHour;
    const isPast = isToday && h < currentHour;

    const cell = document.createElement('div');
    cell.className = `hour-cell ${isOff ? 'is-off' : 'is-on'}${isNow ? ' is-now' : ''}${isPast ? ' is-past' : ''}`;
    cell.title = `${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00 · ${isOff ? 'Відключення' : 'Світло є'}`;

    const num = document.createElement('span');
    num.className = 'hour-cell-num';
    num.textContent = String(h).padStart(2, '0');

    cell.appendChild(num);
    els.hourBlocksGrid.appendChild(cell);
  }

  // Unified chronological schedule list
  const segs = [
    ...q.on.map((iv) => ({ ...iv, isOn: true })),
    ...q.off.map((iv) => ({ ...iv, isOn: false })),
  ].sort((a, b) => a.startMin - b.startMin);

  renderChronologyList(segs, isToday, nowMinutes);
  renderCompareTimelines(day, isToday, nowMinutes);
}

function renderChronologyList(segs, isToday, nowMinutes) {
  els.chronologyList.innerHTML = '';
  for (const seg of segs) {
    const isCurrent = isToday && nowMinutes >= seg.startMin && nowMinutes < seg.endMin;
    const isPast = isToday && seg.endMin <= nowMinutes;

    const li = document.createElement('li');
    li.className = `chrono-item ${seg.isOn ? 'is-on' : 'is-off'}${isCurrent ? ' is-current' : ''}${isPast ? ' is-past' : ''}`;

    const left = document.createElement('div');
    left.className = 'chrono-left';

    const time = document.createElement('span');
    time.className = 'chrono-time';
    time.textContent = `${seg.start} – ${seg.end}`;

    const status = document.createElement('span');
    status.className = 'chrono-status';
    status.textContent = `${seg.isOn ? 'Світло є' : 'Відключення'}${isCurrent ? ' · зараз' : ''}`;

    left.appendChild(time);
    left.appendChild(status);

    const dur = document.createElement('span');
    dur.className = 'chrono-duration';
    dur.textContent = formatDurationMinutes(seg.endMin - seg.startMin);

    li.appendChild(left);
    li.appendChild(dur);
    els.chronologyList.appendChild(li);
  }
}

function renderCompareTimelines(day, isToday, nowMinutes) {
  if (!els.compareSection || !els.compareRows) return;

  if (state.selectedQueues.length < 2) {
    els.compareSection.classList.add('hidden');
    els.compareRows.innerHTML = '';
    return;
  }

  els.compareSection.classList.remove('hidden');
  els.compareRows.innerHTML = '';

  const points = new Set([0, 1440]);
  for (const sq of state.selectedQueues) {
    const q = day.queues[sq];
    if (!q) continue;
    for (const iv of q.off) {
      points.add(iv.startMin);
      points.add(iv.endMin);
    }
  }
  const sortedPoints = Array.from(points).sort((a, b) => a - b);

  // Build individual queue rows
  for (const sq of state.selectedQueues) {
    const q = day.queues[sq];
    if (!q) continue;
    const segs = [
      ...q.on.map((iv) => ({ ...iv, cls: 'seg-on', label: 'Світло є' })),
      ...q.off.map((iv) => ({ ...iv, cls: 'seg-off', label: 'Відключення' })),
    ].sort((a, b) => a.startMin - b.startMin);

    els.compareRows.appendChild(buildCompareRow(sq, segs, isToday, nowMinutes, false));
  }

  // Build combined intersection row
  const summarySegs = [];
  for (let i = 0; i < sortedPoints.length - 1; i++) {
    const startMin = sortedPoints[i];
    const endMin = sortedPoints[i + 1];
    if (endMin <= startMin) continue;

    const mid = (startMin + endMin) / 2;
    let onCount = 0;
    for (const sq of state.selectedQueues) {
      const q = day.queues[sq];
      const isOff = q?.off.some((iv) => mid >= iv.startMin && mid < iv.endMin);
      if (!isOff) onCount++;
    }

    let cls = 'seg-off';
    let label = 'Світла немає ніде';
    if (onCount === state.selectedQueues.length) {
      cls = 'seg-on';
      label = 'Світло є на всіх';
    } else if (onCount > 0) {
      cls = 'seg-partial';
      label = `Світло частково (${onCount}/${state.selectedQueues.length})`;
    }

    const start = `${String(Math.floor(startMin / 60)).padStart(2, '0')}:${String(startMin % 60).padStart(2, '0')}`;
    const end = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
    summarySegs.push({ startMin, endMin, start, end, cls, label });
  }

  els.compareRows.appendChild(buildCompareRow('Спільно', summarySegs, isToday, nowMinutes, true));

  const partialSegs = summarySegs.filter((s) => s.cls === 'seg-partial');
  if (els.compareDiff) {
    if (partialSegs.length === 0) {
      els.compareDiff.textContent = 'Графіки обраних підчерг повністю збігаються протягом доби.';
    } else {
      const ranges = partialSegs.map((s) => `${s.start}–${s.end}`).join(', ');
      els.compareDiff.textContent = `Розбіжності (світло є лише на частині): ${ranges}`;
    }
  }
}

function buildCompareRow(labelText, segs, isToday, nowMinutes, isSummary) {
  const row = document.createElement('div');
  row.className = 'compare-row';

  const label = document.createElement('div');
  label.className = `compare-label${isSummary ? ' is-summary' : ''}`;
  label.textContent = labelText;

  const bar = document.createElement('div');
  bar.className = 'compare-bar';

  for (const seg of segs) {
    const el = document.createElement('div');
    el.className = `timeline-seg ${seg.cls}`;
    el.style.left = `${(seg.startMin / 1440) * 100}%`;
    el.style.width = `${((seg.endMin - seg.startMin) / 1440) * 100}%`;
    el.title = `${labelText} · ${seg.label}: ${seg.start}–${seg.end}`;
    bar.appendChild(el);
  }

  if (isToday) {
    const marker = document.createElement('div');
    marker.className = 'timeline-now-line';
    marker.style.left = `${(nowMinutes / 1440) * 100}%`;
    bar.appendChild(marker);
  }

  row.appendChild(label);
  row.appendChild(bar);
  return row;
}

function renderMatrix() {
  const day = state.schedule?.days?.find((d) => d.date === state.selectedDate);
  if (!day) return;

  els.matrixDateLabel.textContent = day.dateDisplay;
  const now = new Date();
  const isToday = day.date === formatLocalIsoDate(now);
  const currentHour = now.getHours();

  const table = els.matrixTable;
  table.innerHTML = '';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const corner = document.createElement('th');
  corner.className = 'queue-col';
  corner.textContent = 'Черга';
  headRow.appendChild(corner);

  let nowHeaderCell = null;
  for (let h = 0; h < 24; h++) {
    const th = document.createElement('th');
    th.textContent = String(h).padStart(2, '0');
    if (isToday && h === currentHour) {
      th.className = 'col-now';
      nowHeaderCell = th;
    }
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const sq of state.schedule.subqueues) {
    const tr = document.createElement('tr');
    tr.className = `matrix-row${state.selectedQueues.includes(sq) ? ' selected' : ''}`;
    tr.addEventListener('click', () => focusQueue(sq));

    const labelTd = document.createElement('td');
    labelTd.className = 'queue-label';
    labelTd.textContent = sq;
    tr.appendChild(labelTd);

    const offIntervals = day.queues[sq]?.off || [];
    for (let h = 0; h < 24; h++) {
      const hourStart = h * 60;
      const hourEnd = (h + 1) * 60;
      const isOff = offIntervals.some((iv) => iv.startMin < hourEnd && iv.endMin > hourStart);
      const td = document.createElement('td');
      td.className = `${isOff ? 'cell-off' : 'cell-on'}${isToday && h === currentHour ? ' cell-now' : ''}`;
      td.textContent = isOff ? '×' : '';
      td.title = `${sq} · ${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00: ${isOff ? 'відключення' : 'світло є'}`;
      tr.appendChild(td);
    }

    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  // Auto-scroll horizontal table to current hour on today's schedule
  const scrollBox = table.parentElement;
  if (scrollBox && nowHeaderCell) {
    const targetLeft = Math.max(0, nowHeaderCell.offsetLeft - scrollBox.clientWidth / 2 + nowHeaderCell.offsetWidth / 2);
    scrollBox.scrollLeft = targetLeft;
  }
}

function renderAll() {
  if (!state.schedule) return;
  renderQueueButtons();
  renderDayTabs();
  renderActiveQueueTabs();
  renderLiveStatus();
  renderDaySchedule();
  renderMatrix();
}

async function fetchSchedulePayload(forceRefresh) {
  const isGitHubPages = window.location.hostname.endsWith('github.io');

  if (!isGitHubPages) {
    try {
      const res = await fetch(`api/schedule${forceRefresh ? '?refresh=1' : ''}`);
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        return { data: await res.json(), mode: 'api' };
      }
    } catch {
      // Fallback to static snapshot below
    }
  }

  const staticRes = await fetch(`data/schedule.json?t=${Date.now()}`);
  if (!staticRes.ok) {
    throw new Error(`Не вдалося завантажити data/schedule.json (HTTP ${staticRes.status})`);
  }
  return { data: await staticRes.json(), mode: 'static' };
}

async function loadSchedule(forceRefresh = false) {
  els.refreshBtn.disabled = true;
  els.refreshBtn.textContent = 'Оновлення...';

  try {
    const { data, mode } = await fetchSchedulePayload(forceRefresh);

    state.schedule = data;
    if (!state.hasUserSelection && Array.isArray(data.defaultQueues) && data.defaultQueues.length > 0) {
      state.selectedQueues = [...data.defaultQueues];
      state.focusedQueue = data.defaultQueues[0];
    }

    const fetchedTime = new Date(data.fetchedAt).toLocaleString('uk-UA');
    const sourceLabel = mode === 'static' ? 'GitHub Pages snapshot' : 'hoe.com.ua';
    els.syncStatus.textContent = `Оновлено (${sourceLabel}): ${fetchedTime}${data.cached ? ' (кеш)' : ''}`;

    if (data.stale && data.error) {
      showAlert(`Не вдалося оновити з hoe.com.ua (${data.error}). Показано останні збережені дані.`);
    } else {
      showAlert(null);
    }

    renderAll();
  } catch (err) {
    showAlert(`Помилка завантаження: ${err.message}`);
    els.syncStatus.textContent = 'Помилка синхронізації';
  } finally {
    els.refreshBtn.disabled = false;
    els.refreshBtn.textContent = 'Оновити';
  }
}

els.refreshBtn.addEventListener('click', () => loadSchedule(true));
if (els.resetQueuesBtn) {
  els.resetQueuesBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    resetToDefaultQueues();
  });
}

const matrixDetails = document.getElementById('matrixDetails');
if (matrixDetails) {
  matrixDetails.addEventListener('toggle', () => {
    if (matrixDetails.open) renderMatrix();
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

loadSchedule(false);
setInterval(renderLiveStatus, 1000);
setInterval(() => loadSchedule(false), 5 * 60 * 1000);
