'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseHoeHtml } = require('./parser');
const { lookupAddressInfo } = require('./address-lookup');
const dozor = require('./dozor');
const rozklad = require('./rozklad');

const SOURCE_URL = 'https://hoe.com.ua/page/pogodinni-vidkljuchennja';
const OUT_FILE = path.join(__dirname, 'public', 'data', 'schedule.json');
const WIDGET_FILE = path.join(__dirname, 'public', 'data', 'widget.json');
const TRANSPORT_FILE = path.join(__dirname, 'public', 'data', 'transport-54.json');

function formatOffRanges(day, queueId) {
  const off = day?.queues?.[queueId]?.off || [];
  if (!off.length) return 'без відключень';
  return off.map((iv) => `${iv.start}-${iv.end}`).join(', ');
}

function buildWidgetPayload(parsed, defaultQueues, nowIso) {
  const targetQueues = defaultQueues.length > 0 ? defaultQueues : ['1.1'];
  const todayStr = nowIso.slice(0, 10);
  const todayDay = parsed.days.find((d) => d.date === todayStr) || parsed.days[0];
  const tomorrowDay = parsed.days.find((d) => d.date > (todayDay?.date || '')) || null;

  const formatDaySummary = (day) => {
    if (!day) return 'немає даних';
    return targetQueues.map((q) => `${q}: ${formatOffRanges(day, q)}`).join(' | ');
  };

  return {
    queues: targetQueues,
    updatedAt: nowIso,
    todayDate: todayDay ? todayDay.dateDisplay : '',
    todaySummary: formatDaySummary(todayDay),
    tomorrowDate: tomorrowDay ? tomorrowDay.dateDisplay : '',
    tomorrowSummary: tomorrowDay ? formatDaySummary(tomorrowDay) : 'ще не опубліковано',
  };
}

async function resolveAddressFromEnv(prefix, label) {
  const settlement = process.env[`${prefix}_SETTLEMENT`];
  const street = process.env[`${prefix}_STREET`];
  const house = process.env[`${prefix}_HOUSE`];

  if (!settlement || !street || !house) {
    return { queues: [], events: [] };
  }

  try {
    const info = await lookupAddressInfo({ settlement, street, house });
    console.log(`Resolved ${info.queues.length} ${label} queue(s) and ${info.events.length} event(s) from configured secrets.`);
    return info;
  } catch (err) {
    console.warn(`${label} address lookup skipped due to error: ${err.message}`);
    return { queues: [], events: [] };
  }
}

async function main() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  const response = await fetch(SOURCE_URL, {
    signal: controller.signal,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  clearTimeout(timeout);

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const parsed = parseHoeHtml(html);

  if (!parsed.days || parsed.days.length === 0) {
    throw new Error('No schedules found on hoe.com.ua');
  }

  const [defaultInfo, altInfo] = await Promise.all([
    resolveAddressFromEnv('HOE', 'default'),
    resolveAddressFromEnv('HOE_KAM', 'secondary'),
  ]);
  const defaultQueues = defaultInfo.queues;
  const altQueues = altInfo.queues;

  const nowIso = new Date().toISOString();
  const payload = {
    ...parsed,
    defaultQueues,
    altQueues,
    defaultEvents: defaultInfo.events,
    altEvents: altInfo.events,
    fetchedAt: nowIso,
    cached: false,
    stale: false,
    error: null,
  };

  const widgetPayload = buildWidgetPayload(parsed, defaultQueues, nowIso);

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2), 'utf8');
  fs.writeFileSync(WIDGET_FILE, JSON.stringify(widgetPayload, null, 2), 'utf8');
  console.log(`Saved ${parsed.days.length} day(s) to ${OUT_FILE} and ${WIDGET_FILE}`);

  await buildTransportSnapshot(nowIso);
}

async function buildTransportSnapshot(nowIso) {
  try {
    const [route, schedule] = await Promise.all([
      dozor.getRouteByQuery('54'),
      rozklad.getScheduleForRoute('54'),
    ]);
    if (!route) {
      console.warn('Transport route 54 not found, skipping transport-54.json');
      return;
    }
    const transportPayload = {
      route,
      schedule,
      fetchedAt: nowIso,
    };
    fs.writeFileSync(TRANSPORT_FILE, JSON.stringify(transportPayload), 'utf8');
    console.log(`Saved route 54 snapshot to ${TRANSPORT_FILE}`);
  } catch (err) {
    console.warn(`Transport snapshot skipped: ${err.message}`);
  }
}

main().catch((err) => {
  console.error('build-static failed:', err.message);
  process.exit(1);
});
