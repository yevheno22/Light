'use strict';

const STORAGE_KEY = 'hoe_selected_subqueues_v2';
const LEGACY_STORAGE_KEY = 'hoe_selected_subqueue';
const WORKER_API_URL = 'https://light-api.yevheno22.workers.dev';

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
  activeProfile: 'default',
  selectedDate: 'next24',
  viewMode: localStorage.getItem('hoe_view_mode') || (window.innerWidth <= 640 ? 'grid' : 'clock'),
  showPast: false,
};

const els = {
  headerDot: document.getElementById('headerDot'),
  refreshBtn: document.getElementById('refreshBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  fontScaleBtn: document.getElementById('fontScaleBtn'),
  syncStatus: document.getElementById('syncStatus'),
  clockNow: document.getElementById('clockNow'),
  alertBanner: document.getElementById('alertBanner'),
  selectedQueuesLabel: document.getElementById('selectedQueuesLabel'),
  profileSwitch: document.getElementById('profileSwitch'),
  resetQueuesBtn: document.getElementById('resetQueuesBtn'),
  queueGrid: document.getElementById('queueGrid'),
  eventsPanel: document.getElementById('eventsPanel'),
  statusGrid: document.getElementById('statusGrid'),
  dayTabs: document.getElementById('dayTabs'),
  activeQueueTabs: document.getElementById('activeQueueTabs'),
  daySummary: document.getElementById('daySummary'),
  viewToggle: document.getElementById('viewToggle'),
  hourBlocksGrid: document.getElementById('hourBlocksGrid'),
  clockView: document.getElementById('clockView'),
  togglePastBtn: document.getElementById('togglePastBtn'),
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
  state.activeProfile = 'custom';
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.selectedQueues));
}

function applyProfile(profileName) {
  const defaults = state.schedule?.defaultQueues || [];
  const alts = state.schedule?.altQueues || [];

  if (profileName === 'alt' && alts.length > 0) {
    state.activeProfile = 'alt';
    state.selectedQueues = [...alts];
    state.focusedQueue = alts[0];
    renderAll();
    return;
  }

  state.activeProfile = 'default';
  if (defaults.length > 0) {
    state.selectedQueues = [...defaults];
    state.focusedQueue = defaults[0];
  }
  renderAll();
}

function resetToDefaultQueues() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(LEGACY_STORAGE_KEY);
  state.hasUserSelection = false;
  applyProfile('default');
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
  if (state.focusedQueue !== 'combined' && !state.selectedQueues.includes(state.focusedQueue)) {
    state.focusedQueue = state.selectedQueues[0];
  }
  if (state.selectedQueues.length <= 1 && state.focusedQueue === 'combined') {
    state.focusedQueue = state.selectedQueues[0];
  }

  const defaults = state.schedule?.defaultQueues || [];
  const alts = state.schedule?.altQueues || [];
  const isAuto = state.activeProfile === 'default' && !state.hasUserSelection && defaults.length > 0;

  if (els.selectedQueuesLabel) {
    els.selectedQueuesLabel.textContent = `Обрано: ${state.selectedQueues.join(', ')}${isAuto ? ' (за адресою)' : ''}`;
  }
  if (els.profileSwitch) {
    const showSwitch = alts.length > 0;
    els.profileSwitch.classList.toggle('hidden', !showSwitch);
    if (showSwitch) {
      els.profileSwitch.querySelectorAll('.view-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.profile === state.activeProfile);
      });
    }
  }
  if (els.resetQueuesBtn) {
    els.resetQueuesBtn.classList.toggle('hidden', !(state.hasUserSelection && defaults.length > 0 && state.activeProfile !== 'alt'));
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

  if (!state.selectedDate || (state.selectedDate !== 'next24' && !days.some((d) => d.date === state.selectedDate))) {
    state.selectedDate = 'next24';
  }

  els.dayTabs.innerHTML = '';

  const next24Btn = document.createElement('button');
  next24Btn.type = 'button';
  next24Btn.className = `day-tab${state.selectedDate === 'next24' ? ' active' : ''}`;
  next24Btn.textContent = 'Найближчі 24 год';
  next24Btn.addEventListener('click', () => selectDate('next24'));
  els.dayTabs.appendChild(next24Btn);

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

  const combinedBtn = document.createElement('button');
  combinedBtn.type = 'button';
  combinedBtn.className = `day-tab${state.focusedQueue === 'combined' ? ' active' : ''}`;
  combinedBtn.textContent = 'Спільно';
  combinedBtn.addEventListener('click', () => {
    state.focusedQueue = 'combined';
    renderAll();
  });
  els.activeQueueTabs.appendChild(combinedBtn);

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
      headline.textContent = '⚡ Електроенергія є';
      subtext.textContent = nextSeg
        ? `Вимкнуть о ${endTimeStr}`
        : `Світло буде щонайменше до ${endTimeStr}`;
      cLabel.textContent = nextSeg ? 'До відключення' : 'До кінця графіка';
    } else {
      card.classList.add('is-off');
      badge.textContent = `Підчерга ${queueId} · Відключення`;
      headline.textContent = '✕ Світла немає';
      subtext.textContent = nextSeg
        ? `Увімкнуть о ${endTimeStr}`
        : `Відключення до ${endTimeStr}`;
      cLabel.textContent = 'До увімкнення';
    }

    cTimer.textContent = formatCountdown(remainingSec);

    const totalMs = Math.max(1, current.endMs - current.startMs);
    const pct = Math.min(100, Math.max(0, ((nowMs - current.startMs) / totalMs) * 100));
    const progressWrap = document.createElement('div');
    progressWrap.className = 'status-progress';
    const progressFill = document.createElement('div');
    progressFill.className = 'status-progress-fill';
    progressFill.style.width = `${pct.toFixed(1)}%`;
    progressWrap.appendChild(progressFill);
    countdownBox.appendChild(progressWrap);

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

  countdownBox.insertBefore(cTimer, countdownBox.firstChild);
  countdownBox.insertBefore(cLabel, countdownBox.firstChild);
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

function parseUaDateTimeMs(str) {
  const m = String(str || '').match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]), 0, 0).getTime();
}

function getActiveProfileEvents() {
  if (!state.schedule) return [];
  if (state.activeProfile === 'alt') return state.schedule.altEvents || [];
  if (state.activeProfile === 'default') return state.schedule.defaultEvents || [];
  const all = [...(state.schedule.defaultEvents || []), ...(state.schedule.altEvents || [])];
  const seen = new Set();
  return all.filter((ev) => {
    if (ev.queueGpv && !state.selectedQueues.includes(ev.queueGpv)) return false;
    const key = `${ev.workType}|${ev.queueGpv}|${ev.startDisplay}|${ev.endDisplay}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function renderOutageEvents(nowMs) {
  if (!els.eventsPanel) return { hasActiveEmergency: false };
  const rawEvents = getActiveProfileEvents()
    .map((ev) => ({
      ...ev,
      startMs: parseUaDateTimeMs(ev.startDisplay),
      endMs: parseUaDateTimeMs(ev.endDisplay),
    }))
    .filter((ev) => ev.startMs && ev.endMs && ev.endMs > nowMs)
    .sort((a, b) => a.startMs - b.startMs);

  if (rawEvents.length === 0) {
    els.eventsPanel.classList.add('hidden');
    els.eventsPanel.innerHTML = '';
    return { hasActiveEmergency: false };
  }

  els.eventsPanel.classList.remove('hidden');
  els.eventsPanel.innerHTML = '';
  let hasActiveEmergency = false;

  for (const ev of rawEvents) {
    const isActive = nowMs >= ev.startMs && nowMs < ev.endMs;
    const isActiveEmergency = isActive && ev.isEmergency;
    if (isActiveEmergency) hasActiveEmergency = true;

    const card = document.createElement('div');
    card.className = `event-card ${isActiveEmergency ? 'is-active-emergency' : 'is-planned'}`;

    const info = document.createElement('div');
    info.className = 'event-info';

    const title = document.createElement('div');
    title.className = 'event-title';
    const queueLabel = ev.queueGpv ? ` (підчерга ${ev.queueGpv})` : '';
    const icon = isActiveEmergency ? '⚠️' : '🔧';
    const typeLabel = ev.isEmergency ? 'Аварійне відключення' : `${ev.workType || 'Планові роботи'}`;
    title.textContent = `${icon} ${typeLabel}${queueLabel}${isActive && !ev.isEmergency ? ' · триває зараз' : ''}`;

    const range = document.createElement('div');
    range.className = 'event-time-range';
    range.textContent = `${ev.startDisplay}–${ev.endDisplay}`;

    info.appendChild(title);
    info.appendChild(range);
    card.appendChild(info);

    if (isActive) {
      const cd = document.createElement('div');
      cd.className = 'event-countdown';

      const cdLabel = document.createElement('span');
      cdLabel.className = 'event-countdown-label';
      cdLabel.textContent = 'Орієнтовно до відновлення';

      const cdVal = document.createElement('span');
      cdVal.className = 'event-countdown-value';
      cdVal.textContent = formatCountdown((ev.endMs - nowMs) / 1000);

      cd.appendChild(cdLabel);
      cd.appendChild(cdVal);
      card.appendChild(cd);
    }

    els.eventsPanel.appendChild(card);
  }

  return { hasActiveEmergency };
}

function renderLiveStatus() {
  const now = new Date();
  const nowMs = now.getTime();
  els.clockNow.textContent = `Зараз: ${now.toLocaleTimeString('uk-UA')}`;

  if (!state.schedule?.days?.length) return;

  const { hasActiveEmergency } = renderOutageEvents(nowMs);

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
  if (hasActiveEmergency) els.headerDot.classList.add('is-off');
  else if (anyOn) els.headerDot.classList.add('is-on');
  else if (anyOff) els.headerDot.classList.add('is-off');
}

function buildCombinedSegments(windowStartMs, windowEndMs, nowMs) {
  const queueSegments = new Map();
  const boundaries = new Set([windowStartMs, windowEndMs]);

  for (const sq of state.selectedQueues) {
    const segs = buildContinuousSegments(sq).filter((s) => s.endMs > windowStartMs && s.startMs < windowEndMs);
    queueSegments.set(sq, segs);
    for (const s of segs) {
      boundaries.add(Math.max(windowStartMs, s.startMs));
      boundaries.add(Math.min(windowEndMs, s.endMs));
    }
  }

  const sortedPoints = Array.from(boundaries).sort((a, b) => a - b);
  const merged = [];

  for (let i = 0; i < sortedPoints.length - 1; i++) {
    const startMs = sortedPoints[i];
    const endMs = sortedPoints[i + 1];
    if (endMs <= startMs) continue;

    const mid = (startMs + endMs) / 2;
    const onQueues = [];
    const offQueues = [];

    for (const sq of state.selectedQueues) {
      const seg = (queueSegments.get(sq) || []).find((s) => mid >= s.startMs && mid < s.endMs);
      if (!seg || seg.isOn) onQueues.push(sq);
      else offQueues.push(sq);
    }

    const key = `${onQueues.join(',')}|${offQueues.join(',')}`;
    const prev = merged[merged.length - 1];
    if (prev && prev.key === key && prev.endMs === startMs) {
      prev.endMs = endMs;
    } else {
      merged.push({ startMs, endMs, onQueues, offQueues, key });
    }
  }

  return merged.map((item) => {
    let stateKind = 'partial';
    let label = `Лише ${item.onQueues.join(', ')}`;
    if (item.offQueues.length === 0) {
      stateKind = 'on';
      label = 'На всіх є';
    } else if (item.onQueues.length === 0) {
      stateKind = 'off';
      label = 'Немає ніде';
    }

    return {
      startMs: item.startMs,
      endMs: item.endMs,
      start: formatTimeFromMs(item.startMs),
      end: formatTimeFromMs(item.endMs),
      startMin: Math.round((item.startMs - windowStartMs) / 60000),
      endMin: Math.round((item.endMs - windowStartMs) / 60000),
      isOn: item.offQueues.length === 0,
      isPartial: stateKind === 'partial',
      stateKind,
      label,
      isCurrent: nowMs >= item.startMs && nowMs < item.endMs,
      isPast: item.endMs <= nowMs,
    };
  });
}

function getHoursForDate(dateKey, queueId, now) {
  const nowMs = now.getTime();
  const isCombined = queueId === 'combined' && state.selectedQueues.length > 1;

  if (dateKey === 'next24') {
    const startHour = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), 0, 0, 0).getTime();
    const windowStart = nowMs;
    const windowEnd = windowStart + 24 * 3600000;

    if (isCombined) {
      const allSegs = buildCombinedSegments(startHour, startHour + 24 * 3600000, nowMs);
      const hours = [];
      for (let i = 0; i < 24; i++) {
        const mid = startHour + i * 3600000 + 1800000;
        const match = allSegs.find((s) => mid >= s.startMs && mid < s.endMs);
        const dt = new Date(startHour + i * 3600000);
        const kind = match ? match.stateKind : 'on';
        hours.push({
          hour: dt.getHours(),
          stateKind: kind,
          isOff: kind === 'off',
          hasData: Boolean(match),
          isNow: i === 0,
          isPast: false,
          title: `${String(dt.getHours()).padStart(2, '0')}:00–${String((dt.getHours() + 1) % 24).padStart(2, '0')}:00 · ${match ? match.label : 'Немає даних'}`,
        });
      }
      const chronoSegs = buildCombinedSegments(windowStart, windowEnd, nowMs);
      return { hours, chronoSegs, isNext24: true, isCombined: true, day: null };
    }

    const segs = buildContinuousSegments(queueId);
    const hours = [];
    for (let i = 0; i < 24; i++) {
      const slotStart = startHour + i * 3600000;
      const mid = slotStart + 1800000;
      const match = segs.find((s) => mid >= s.startMs && mid < s.endMs);
      const dt = new Date(slotStart);
      const kind = !match ? 'unknown' : match.isOn ? 'on' : 'off';
      hours.push({
        hour: dt.getHours(),
        stateKind: kind,
        isOff: kind === 'off',
        hasData: Boolean(match),
        isNow: i === 0,
        isPast: false,
        title: `${String(dt.getHours()).padStart(2, '0')}:00–${String((dt.getHours() + 1) % 24).padStart(2, '0')}:00 · ${match ? (match.isOn ? 'Світло є' : 'Відключення') : 'Немає даних'}`,
      });
    }

    const chronoSegs = segs
      .filter((s) => s.endMs > windowStart && s.startMs < windowEnd)
      .map((s) => {
        const clampedStart = Math.max(s.startMs, windowStart);
        const clampedEnd = Math.min(s.endMs, windowEnd);
        return {
          start: formatTimeFromMs(clampedStart),
          end: formatTimeFromMs(clampedEnd),
          startMin: Math.round((clampedStart - windowStart) / 60000),
          endMin: Math.round((clampedEnd - windowStart) / 60000),
          isOn: s.isOn,
          stateKind: s.isOn ? 'on' : 'off',
          label: s.isOn ? 'Світло є' : 'Відключення',
          isCurrent: nowMs >= clampedStart && nowMs < clampedEnd,
          isPast: false,
        };
      });

    return { hours, chronoSegs, isNext24: true, isCombined: false, day: null };
  }

  const day = state.schedule?.days?.find((d) => d.date === dateKey);
  if (!day) return null;

  const todayIso = formatLocalIsoDate(now);
  const isToday = day.date === todayIso;
  const currentHour = now.getHours();
  const nowMinutes = currentHour * 60 + now.getMinutes();

  if (isCombined) {
    const [y, m, d] = day.date.split('-').map(Number);
    const dayStartMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    const chronoSegs = buildCombinedSegments(dayStartMs, dayStartMs + 24 * 3600000, nowMs);
    const hours = [];
    for (let h = 0; h < 24; h++) {
      const mid = dayStartMs + h * 3600000 + 1800000;
      const match = chronoSegs.find((s) => mid >= s.startMs && mid < s.endMs);
      const kind = match ? match.stateKind : 'on';
      hours.push({
        hour: h,
        stateKind: kind,
        isOff: kind === 'off',
        hasData: true,
        isNow: isToday && h === currentHour,
        isPast: isToday && h < currentHour,
        title: `${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00 · ${match ? match.label : ''}`,
      });
    }
    return { hours, chronoSegs, isNext24: false, isCombined: true, isToday, nowMinutes, day };
  }

  const q = day.queues[queueId];
  if (!q) return null;

  const hours = [];
  for (let h = 0; h < 24; h++) {
    const hourStart = h * 60;
    const hourEnd = (h + 1) * 60;
    const isOff = q.off.some((iv) => iv.startMin < hourEnd && iv.endMin > hourStart);
    hours.push({
      hour: h,
      stateKind: isOff ? 'off' : 'on',
      isOff,
      hasData: true,
      isNow: isToday && h === currentHour,
      isPast: isToday && h < currentHour,
      title: `${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00 · ${isOff ? 'Відключення' : 'Світло є'}`,
    });
  }

  const chronoSegs = [
    ...q.on.map((iv) => ({ ...iv, isOn: true, stateKind: 'on', label: 'Світло є' })),
    ...q.off.map((iv) => ({ ...iv, isOn: false, stateKind: 'off', label: 'Відключення' })),
  ]
    .sort((a, b) => a.startMin - b.startMin)
    .map((seg) => ({
      ...seg,
      isCurrent: isToday && nowMinutes >= seg.startMin && nowMinutes < seg.endMin,
      isPast: isToday && seg.endMin <= nowMinutes,
    }));

  return { hours, chronoSegs, isNext24: false, isCombined: false, isToday, nowMinutes, day };
}

function renderClockView(hours, totalOnMin, labelTitle) {
  const cx = 120;
  const cy = 120;
  const r = 84;
  const strokeW = 28;
  const labelR = 110;

  const polar = (radius, angleDeg) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  };

  let paths = '';
  for (let i = 0; i < 24; i++) {
    const slot = hours[i];
    const startDeg = i * 15 + 0.7;
    const endDeg = (i + 1) * 15 - 0.7;
    const p1 = polar(r, startDeg);
    const p2 = polar(r, endDeg);
    const color = !slot.hasData
      ? 'var(--border)'
      : slot.stateKind === 'off'
      ? 'rgba(239, 68, 68, 0.85)'
      : slot.stateKind === 'partial'
      ? 'rgba(245, 158, 11, 0.85)'
      : 'rgba(34, 197, 94, 0.78)';
    const opacity = slot.isPast ? '0.52' : '1';
    paths += `<path d="M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${r} ${r} 0 0 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-opacity="${opacity}"><title>${slot.title}</title></path>`;

    if (slot.isNow) {
      const np1 = polar(r - strokeW / 2 - 3, i * 15);
      const np2 = polar(r + strokeW / 2 + 3, i * 15);
      paths += `<line x1="${np1.x.toFixed(1)}" y1="${np1.y.toFixed(1)}" x2="${np2.x.toFixed(1)}" y2="${np2.y.toFixed(1)}" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/>`;
    }

    if (i % 3 === 0) {
      const lp = polar(labelR, i * 15);
      paths += `<text x="${lp.x.toFixed(1)}" y="${lp.y.toFixed(1)}" fill="var(--clock-hour-text)" font-size="13" font-weight="600" text-anchor="middle" dominant-baseline="central">${String(slot.hour).padStart(2, '0')}</text>`;
    }
  }

  const centerText = `
    <text x="${cx}" y="${cy - 8}" fill="var(--clock-ring-text)" font-size="15" font-weight="700" text-anchor="middle">${labelTitle}</text>
    <text x="${cx}" y="${cy + 12}" fill="var(--on-text)" font-size="13" font-weight="600" text-anchor="middle">${formatDurationMinutes(totalOnMin)} світла</text>
  `;

  els.clockView.innerHTML = `<svg class="clock-svg" viewBox="0 0 240 240">${paths}${centerText}</svg>`;
}

function renderDaySchedule() {
  const now = new Date();
  const data = getHoursForDate(state.selectedDate, state.focusedQueue, now);
  if (!data) return;

  const { hours, chronoSegs, isNext24, isCombined } = data;
  const totalOffMin = chronoSegs.filter((s) => s.stateKind === 'off').reduce((acc, iv) => acc + (iv.endMin - iv.startMin), 0);
  const totalOnMin = chronoSegs.filter((s) => s.stateKind === 'on' || s.stateKind === 'partial').reduce((acc, iv) => acc + (iv.endMin - iv.startMin), 0);

  els.totalOnBadge.textContent = isCombined
    ? `Є (хоч десь): ${formatDurationMinutes(totalOnMin)}`
    : `Світло: ${formatDurationMinutes(totalOnMin)}`;
  els.totalOffBadge.textContent = `Без світла: ${formatDurationMinutes(totalOffMin)}`;

  const titleLabel = isCombined ? `Спільно (${state.selectedQueues.join(', ')})` : `Підчерга ${state.focusedQueue}`;
  els.daySummary.textContent = isNext24
    ? `${titleLabel} · наступні 24 год`
    : `${titleLabel} · зі світлом ${formatDurationMinutes(totalOnMin)} / без світла ${formatDurationMinutes(totalOffMin)}`;

  if (els.viewToggle) {
    els.viewToggle.querySelectorAll('.view-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === state.viewMode);
    });
  }

  if (state.viewMode === 'clock') {
    els.hourBlocksGrid.classList.add('hidden');
    els.clockView.classList.remove('hidden');
    renderClockView(hours, totalOnMin, isCombined ? 'Спільно' : state.focusedQueue);
  } else {
    els.clockView.classList.add('hidden');
    els.hourBlocksGrid.classList.remove('hidden');
    els.hourBlocksGrid.innerHTML = '';
    for (const slot of hours) {
      const cell = document.createElement('div');
      const stateCls = !slot.hasData ? '' : `is-${slot.stateKind}`;
      cell.className = `hour-cell ${stateCls}${slot.isNow ? ' is-now' : ''}${slot.isPast ? ' is-past' : ''}`;
      cell.title = slot.title;

      const num = document.createElement('span');
      num.className = 'hour-cell-num';
      num.textContent = String(slot.hour).padStart(2, '0');
      cell.appendChild(num);
      els.hourBlocksGrid.appendChild(cell);
    }
  }

  renderChronologyList(chronoSegs);
}

function renderChronologyList(segs) {
  const pastCount = segs.filter((s) => s.isPast).length;
  if (els.togglePastBtn) {
    els.togglePastBtn.classList.toggle('hidden', pastCount === 0);
    els.togglePastBtn.textContent = state.showPast ? `Сховати минулі (${pastCount}) ▴` : `Минулі (${pastCount}) ▾`;
  }

  const visibleSegs = state.showPast ? segs : segs.filter((s) => !s.isPast);
  els.chronologyList.innerHTML = '';

  for (const seg of visibleSegs) {
    const li = document.createElement('li');
    li.className = `chrono-item is-${seg.stateKind}${seg.isCurrent ? ' is-current' : ''}${seg.isPast ? ' is-past' : ''}`;

    const top = document.createElement('div');
    top.className = 'chrono-top';

    const time = document.createElement('span');
    time.className = 'chrono-time';
    time.textContent = `${seg.start}–${seg.end}`;

    const dur = document.createElement('span');
    dur.className = 'chrono-duration';
    dur.textContent = formatDurationMinutes(seg.endMin - seg.startMin);

    top.appendChild(time);
    top.appendChild(dur);

    const status = document.createElement('span');
    status.className = 'chrono-status';
    status.textContent = `${seg.label}${seg.isCurrent ? ' · зараз' : ''}`;

    li.appendChild(top);
    li.appendChild(status);
    els.chronologyList.appendChild(li);
  }
}

function renderMatrix() {
  const now = new Date();
  const todayIso = formatLocalIsoDate(now);
  const targetDate = state.selectedDate === 'next24' ? todayIso : state.selectedDate;
  const day = state.schedule?.days?.find((d) => d.date === targetDate) || state.schedule?.days?.[state.schedule.days.length - 1];
  if (!day) return;

  els.matrixDateLabel.textContent = day.dateDisplay;
  const isToday = day.date === todayIso;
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
      // Fallback below
    }
  }

  try {
    const workerRes = await fetch(`${WORKER_API_URL}/schedule?t=${Date.now()}`);
    if (workerRes.ok) {
      return { data: await workerRes.json(), mode: 'worker' };
    }
  } catch {
    // Fallback to static snapshot below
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
    const sourceLabel = mode === 'static' ? 'GitHub Pages snapshot' : mode === 'worker' ? 'hoe.com.ua live' : 'hoe.com.ua';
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

if (els.profileSwitch) {
  els.profileSwitch.addEventListener('click', (e) => {
    const btn = e.target.closest('.view-btn');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    applyProfile(btn.dataset.profile);
  });
}

if (els.togglePastBtn) {
  els.togglePastBtn.addEventListener('click', () => {
    state.showPast = !state.showPast;
    renderDaySchedule();
  });
}

if (els.viewToggle) {
  els.viewToggle.addEventListener('click', (e) => {
    const btn = e.target.closest('.view-btn');
    if (!btn) return;
    state.viewMode = btn.dataset.view;
    localStorage.setItem('hoe_view_mode', state.viewMode);
    renderDaySchedule();
  });
}

const matrixDetails = document.getElementById('matrixDetails');
if (matrixDetails) {
  matrixDetails.addEventListener('toggle', () => {
    if (matrixDetails.open) renderMatrix();
  });
}

function syncDisplayControls() {
  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  if (els.themeToggleBtn) {
    els.themeToggleBtn.textContent = theme === 'light' ? '🌙 Темна' : '☀️ Світла';
    els.themeToggleBtn.setAttribute('aria-pressed', String(theme === 'light'));
  }
  const metaTheme = document.getElementById('themeColorMeta');
  if (metaTheme) metaTheme.content = theme === 'light' ? '#f8fafc' : '#0b0f17';

  const isLarge = document.documentElement.dataset.fontScale === 'large';
  if (els.fontScaleBtn) {
    els.fontScaleBtn.setAttribute('aria-pressed', String(isLarge));
    els.fontScaleBtn.textContent = isLarge ? 'A−' : 'A+';
  }
}

syncDisplayControls();

if (els.themeToggleBtn) {
  els.themeToggleBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('light_app_theme', next); } catch {}
    syncDisplayControls();
  });
}

if (els.fontScaleBtn) {
  els.fontScaleBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.fontScale === 'large' ? 'normal' : 'large';
    if (next === 'large') document.documentElement.dataset.fontScale = 'large';
    else delete document.documentElement.dataset.fontScale;
    try { localStorage.setItem('light_app_font_scale', next); } catch {}
    syncDisplayControls();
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
