'use strict';

const ROZKLAD_BASE = 'https://khm.rozklad.in.ua';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

let indexCache = null;
let indexFetchedAt = 0;
const routeCache = new Map();

function decodeHtml(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function fetchHtml(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) throw new Error(`Rozklad HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timeout);
  }
}

async function getRouteIndex() {
  const now = Date.now();
  if (indexCache && now - indexFetchedAt < CACHE_TTL_MS) {
    return indexCache;
  }

  const html = await fetchHtml(`${ROZKLAD_BASE}/`);
  const links = [];
  const regex = /<a[^>]+href=["'](\/home\/schedule\/\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    const href = m[1];
    const text = decodeHtml(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const numMatch = text.match(/^(\d+[а-яА-Яa-zA-Z]?)\s+(.+)$/);
    if (numMatch) {
      links.push({
        href,
        shortName: numMatch[1],
        name: text,
      });
    }
  }

  indexCache = links;
  indexFetchedAt = now;
  return links;
}

function parseScheduleTable(tableHtml) {
  const rows = [...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const byHour = [];
  const times = [];

  for (const rowMatch of rows) {
    const cells = [...rowMatch[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)]
      .map((c) => decodeHtml(c[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    if (cells.length < 2) continue;
    const hourNum = Number(cells[0]);
    if (!Number.isInteger(hourNum) || hourNum < 0 || hourNum > 23) continue;

    const mins = cells
      .slice(1)
      .filter((v) => /^\d{1,2}$/.test(v))
      .map((v) => v.padStart(2, '0'));

    if (mins.length === 0) continue;
    const hourStr = String(hourNum).padStart(2, '0');
    byHour.push({ hour: hourStr, minutes: mins });
    for (const min of mins) {
      times.push(`${hourStr}:${min}`);
    }
  }

  return { byHour, times };
}

async function getScheduleForRoute(shortNameQuery) {
  const q = String(shortNameQuery || '').trim();
  const now = Date.now();
  const cached = routeCache.get(q);
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const index = await getRouteIndex();
  const entry = index.find((r) => r.shortName === q) || index.find((r) => r.shortName.toLowerCase() === q.toLowerCase());
  if (!entry) {
    return null;
  }

  const url = `${ROZKLAD_BASE}${entry.href}`;
  const html = await fetchHtml(url);
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => parseScheduleTable(m[1]));

  // khm.rozklad.in.ua sometimes renders duplicate mobile/desktop tables;
  // only include the second direction if its times actually differ.
  const dir1Workdays = tables[0] || { byHour: [], times: [] };
  const dir1Weekends = tables[1] || dir1Workdays;
  const hasDistinctDir2 =
    tables[2] &&
    tables[2].times.length > 0 &&
    JSON.stringify(tables[2].times) !== JSON.stringify(dir1Workdays.times);

  const data = {
    sourceUrl: url,
    shortName: entry.shortName,
    name: entry.name,
    directions: [
      {
        label: entry.name,
        workdays: dir1Workdays,
        weekends: dir1Weekends,
      },
      ...(hasDistinctDir2
        ? [
            {
              label: 'Зворотній напрямок',
              workdays: tables[2],
              weekends: tables[3] || tables[2],
            },
          ]
        : []),
    ],
    fetchedAt: new Date().toISOString(),
  };

  routeCache.set(q, { data, fetchedAt: now });
  return data;
}

module.exports = {
  getScheduleForRoute,
};
