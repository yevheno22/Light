'use strict';

const STORAGE_KEY = 'hoe_selected_subqueue';

const state = {
  schedule: null,
  selectedQueue: localStorage.getItem(STORAGE_KEY) || '1.1',
  selectedDate: null,
};

const els = {
  headerDot: document.getElementById('headerDot'),
  refreshBtn: document.getElementById('refreshBtn'),
  syncStatus: document.getElementById('syncStatus'),
  clockNow: document.getElementById('clockNow'),
  alertBanner: document.getElementById('alertBanner'),
  queueGrid: document.getElementById('queueGrid'),
  statusCard: document.getElementById('statusCard'),
  statusBadge: document.getElementById('statusBadge'),
  statusHeadline: document.getElementById('statusHeadline'),
  statusSubtext: document.getElementById('statusSubtext'),
  countdownLabel: document.getElementById('countdownLabel'),
  countdownTimer: document.getElementById('countdownTimer'),
  countdownNext: document.getElementById('countdownNext'),
  dayTabs: document.getElementById('dayTabs'),
  daySummary: document.getElementById('daySummary'),
  timelineBar: document.getElementById('timelineBar'),
  timelineHours: document.getElementById('timelineHours'),
  onList: document.getElementById('onList'),
  offList: document.getElementById('offList'),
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

function selectQueue(queueId) {
  state.selectedQueue = queueId;
  localStorage.setItem(STORAGE_KEY, queueId);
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

  if (!subqueues.includes(state.selectedQueue)) {
    state.selectedQueue = subqueues[0];
  }

  els.queueGrid.innerHTML = '';
  for (const sq of subqueues) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `queue-btn${sq === state.selectedQueue ? ' active' : ''}`;
    btn.textContent = sq;
    btn.addEventListener('click', () => selectQueue(sq));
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

/**
 * Builds a continuous timeline across all known days starting from today,
 * merging adjacent intervals of the same state across midnight (24:00 -> 00:00).
 */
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

function renderLiveStatus() {
  const now = new Date();
  const nowMs = now.getTime();
  els.clockNow.textContent = `Зараз: ${now.toLocaleTimeString('uk-UA')}`;

  if (!state.schedule?.days?.length) return;

  const segments = buildContinuousSegments(state.selectedQueue);
  const current = segments.find((seg) => nowMs >= seg.startMs && nowMs < seg.endMs);

  els.statusCard.classList.remove('is-on', 'is-off');
  els.headerDot.classList.remove('is-on', 'is-off');

  if (!current) {
    els.statusBadge.textContent = `Підчерга ${state.selectedQueue}`;
    els.statusHeadline.textContent = 'Немає графіка на поточний час';
    els.statusSubtext.textContent = 'Оберіть доступний день нижче, щоб переглянути розклад.';
    els.countdownLabel.textContent = 'Статус';
    els.countdownTimer.textContent = '--:--:--';
    els.countdownNext.textContent = '';
    return;
  }

  const currentIdx = segments.indexOf(current);
  const nextSeg = segments[currentIdx + 1] || null;
  const remainingSec = (current.endMs - nowMs) / 1000;
  const endTimeStr = formatTimeFromMs(current.endMs);

  if (current.isOn) {
    els.statusCard.classList.add('is-on');
    els.headerDot.classList.add('is-on');
    els.statusBadge.textContent = `Підчерга ${state.selectedQueue} · Світло є`;
    els.statusHeadline.textContent = 'Зараз електроенергія є';
    els.statusSubtext.textContent = nextSeg
      ? `Вимкнуть о ${endTimeStr}`
      : `За відомим графіком світло буде щонайменше до ${endTimeStr}`;
    els.countdownLabel.textContent = nextSeg ? 'До відключення' : 'До кінця відомого графіка';
  } else {
    els.statusCard.classList.add('is-off');
    els.headerDot.classList.add('is-off');
    els.statusBadge.textContent = `Підчерга ${state.selectedQueue} · Відключення`;
    els.statusHeadline.textContent = 'Зараз світла немає';
    els.statusSubtext.textContent = nextSeg
      ? `Увімкнуть о ${endTimeStr}`
      : `За графіком відключення триває до ${endTimeStr}`;
    els.countdownLabel.textContent = 'До увімкнення';
  }

  els.countdownTimer.textContent = formatCountdown(remainingSec);

  if (nextSeg) {
    const nextDuration = Math.round((nextSeg.endMs - nextSeg.startMs) / 60000);
    const nextStartStr = formatTimeFromMs(nextSeg.startMs);
    const nextEndStr = formatTimeFromMs(nextSeg.endMs);
    els.countdownNext.textContent = nextSeg.isOn
      ? `Далі світло буде ${nextStartStr}–${nextEndStr} (${formatDurationMinutes(nextDuration)})`
      : `Далі відключення ${nextStartStr}–${nextEndStr} (${formatDurationMinutes(nextDuration)})`;
  } else {
    els.countdownNext.textContent = 'Графік на наступну добу ще не опублікований';
  }
}

function renderDaySchedule() {
  const day = state.schedule?.days?.find((d) => d.date === state.selectedDate);
  if (!day) return;

  const q = day.queues[state.selectedQueue];
  if (!q) return;

  const totalOffMin = q.off.reduce((acc, iv) => acc + (iv.endMin - iv.startMin), 0);
  const totalOnMin = 1440 - totalOffMin;

  els.totalOnBadge.textContent = formatDurationMinutes(totalOnMin);
  els.totalOffBadge.textContent = formatDurationMinutes(totalOffMin);
  els.daySummary.textContent = `Підчерга ${state.selectedQueue} · зі світлом ${formatDurationMinutes(totalOnMin)} / без світла ${formatDurationMinutes(totalOffMin)}`;

  // Timeline bar
  const segs = [
    ...q.on.map((iv) => ({ ...iv, isOn: true })),
    ...q.off.map((iv) => ({ ...iv, isOn: false })),
  ].sort((a, b) => a.startMin - b.startMin);

  els.timelineBar.innerHTML = '';
  for (const seg of segs) {
    const el = document.createElement('div');
    el.className = `timeline-seg ${seg.isOn ? 'seg-on' : 'seg-off'}`;
    const leftPct = (seg.startMin / 1440) * 100;
    const widthPct = ((seg.endMin - seg.startMin) / 1440) * 100;
    el.style.left = `${leftPct}%`;
    el.style.width = `${widthPct}%`;
    el.title = `${seg.isOn ? 'Світло є' : 'Відключення'}: ${seg.start}–${seg.end}`;
    els.timelineBar.appendChild(el);
  }

  const now = new Date();
  const todayIso = formatLocalIsoDate(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  if (day.date === todayIso) {
    const marker = document.createElement('div');
    marker.className = 'timeline-now';
    marker.style.left = `${(nowMinutes / 1440) * 100}%`;
    els.timelineBar.appendChild(marker);
  }

  els.timelineHours.innerHTML = '';
  for (let h = 0; h < 24; h += 2) {
    const span = document.createElement('span');
    span.textContent = `${String(h).padStart(2, '0')}:00`;
    els.timelineHours.appendChild(span);
  }

  // Lists
  renderIntervalList(els.onList, q.on, day.date === todayIso, nowMinutes, 'Протягом доби світла не буде');
  renderIntervalList(els.offList, q.off, day.date === todayIso, nowMinutes, 'Відключень не заплановано');
}

function renderIntervalList(container, intervals, isToday, nowMinutes, emptyText) {
  container.innerHTML = '';
  if (!intervals.length) {
    const li = document.createElement('li');
    li.className = 'interval-item';
    li.textContent = emptyText;
    container.appendChild(li);
    return;
  }

  for (const iv of intervals) {
    const li = document.createElement('li');
    const isCurrent = isToday && nowMinutes >= iv.startMin && nowMinutes < iv.endMin;
    li.className = `interval-item${isCurrent ? ' is-current' : ''}`;

    const timeSpan = document.createElement('span');
    timeSpan.textContent = `${iv.start} – ${iv.end}${isCurrent ? ' (зараз)' : ''}`;

    const durSpan = document.createElement('span');
    durSpan.className = 'interval-duration';
    durSpan.textContent = formatDurationMinutes(iv.endMin - iv.startMin);

    li.appendChild(timeSpan);
    li.appendChild(durSpan);
    container.appendChild(li);
  }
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
  corner.textContent = 'Черга';
  headRow.appendChild(corner);

  for (let h = 0; h < 24; h++) {
    const th = document.createElement('th');
    th.textContent = String(h).padStart(2, '0');
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const sq of state.schedule.subqueues) {
    const tr = document.createElement('tr');
    tr.className = `matrix-row${sq === state.selectedQueue ? ' selected' : ''}`;
    tr.addEventListener('click', () => selectQueue(sq));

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
}

function renderAll() {
  if (!state.schedule) return;
  renderQueueButtons();
  renderDayTabs();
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

loadSchedule(false);
setInterval(renderLiveStatus, 1000);
setInterval(() => loadSchedule(false), 5 * 60 * 1000);
