'use strict';

const BASE_URL = 'https://hoe.com.ua';

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'application/json, text/html;q=0.9, */*;q=0.8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${BASE_URL}/shutdown/queue`,
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchText(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'text/html, */*;q=0.8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${BASE_URL}/shutdown/queue`,
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeStr(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['`ʼ’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function stripAddressDecorations(str) {
  return String(str || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(?:^|\s)(?:м|с|смт|село|місто|вул|вулиця|пров|провулок|просп|проспект|бульв|бульвар|пл|площа|наб|набережна|туп|тупик)\.?\s+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function queryWithFallback(buildUrl, rawQuery) {
  const candidates = [rawQuery];
  const cleaned = stripAddressDecorations(rawQuery);
  if (cleaned && normalizeStr(cleaned) !== normalizeStr(rawQuery)) {
    candidates.push(cleaned);
  }

  // hoe.com.ua stores Ukrainian street names with typographic apostrophe (U+2019)
  const expanded = [];
  for (const c of candidates) {
    expanded.push(c);
    if (c.includes("'")) expanded.push(c.replace(/'/g, '’'));
    if (c.includes('’')) expanded.push(c.replace(/’/g, "'"));
  }

  let lastResult = [];
  for (const term of expanded) {
    const res = await fetchJson(buildUrl(term));
    if (Array.isArray(res) && res.length > 0) return res;
    lastResult = res;
  }

  return lastResult;
}

function pickBestMatch(items, query) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const q = normalizeStr(query);
  const exact = items.find((item) => normalizeStr(item.text) === q);
  if (exact) return exact;
  const starts = items.find((item) => normalizeStr(item.text).startsWith(q));
  if (starts) return starts;
  const includes = items.find((item) => normalizeStr(item.text).includes(q));
  return includes || items[0];
}

function parseQueuesFromHtml(html) {
  const clean = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const gpvMatch = clean.match(/ГПВ[^:]*:\s*([0-9.,\s]+)/i);
  const source = gpvMatch ? gpvMatch[1] : clean;
  const matches = source.match(/\b\d+\.\d+\b/g) || [];
  return Array.from(new Set(matches));
}

function parseEventsFromHtml(html) {
  if (!html) return [];
  const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const body = tbodyMatch ? tbodyMatch[1] : html;
  const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const events = [];

  for (const row of rows) {
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim()
    );
    if (cells.length < 6) continue;
    const [workType, outageType, queueGpv, queueGav, startDisplay, endDisplay] = cells;
    if (!/\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2}/.test(startDisplay)) continue;
    const isEmergency = /авар/i.test(`${workType} ${outageType}`);
    events.push({
      workType,
      outageType,
      queueGpv: queueGpv === '-' ? '' : queueGpv,
      queueGav: queueGav === '-' ? '' : queueGav,
      startDisplay,
      endDisplay,
      isEmergency,
    });
  }

  return events;
}

async function lookupAddressInfo({ settlement, street, house }) {
  if (!settlement || !street || !house) {
    throw new Error('Потрібні параметри: settlement, street, house');
  }

  const settlements = await queryWithFallback(
    (q) => `${BASE_URL}/settlements?term=${encodeURIComponent(q)}`,
    settlement
  );
  const matchedSettlement = pickBestMatch(settlements, settlement);
  if (!matchedSettlement) {
    throw new Error(`Населений пункт не знайдено: ${settlement}`);
  }

  const streets = await queryWithFallback(
    (q) => `${BASE_URL}/streets/${encodeURIComponent(matchedSettlement.id)}?term=${encodeURIComponent(q)}`,
    street
  );
  const matchedStreet = pickBestMatch(streets, street);
  if (!matchedStreet) {
    throw new Error(`Вулицю не знайдено: ${street}`);
  }

  const houses = await fetchJson(
    `${BASE_URL}/houses/${encodeURIComponent(matchedStreet.id)}`
  );
  const targetHouse = normalizeStr(house);
  const matchedHouse =
    (Array.isArray(houses) && houses.find((h) => normalizeStr(h) === targetHouse)) || house;

  const body = new URLSearchParams({
    streetId: String(matchedStreet.id),
    house: String(matchedHouse),
  }).toString();

  const postHeaders = {
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'X-Requested-With': 'XMLHttpRequest',
  };

  const [queuesHtml, eventsHtml] = await Promise.all([
    fetchText(`${BASE_URL}/shutdown-queues`, {
      method: 'POST',
      headers: postHeaders,
      body,
    }),
    fetchText(`${BASE_URL}/shutdown-events`, {
      method: 'POST',
      headers: { ...postHeaders, Referer: `${BASE_URL}/shutdown/new` },
      body,
    }).catch(() => ''),
  ]);

  const queues = parseQueuesFromHtml(queuesHtml);
  if (queues.length === 0) {
    throw new Error('Не вдалося визначити підчергу ГПВ для вказаної адреси');
  }

  const events = parseEventsFromHtml(eventsHtml);
  return { queues, events };
}

async function lookupQueuesByAddress(params) {
  const { queues } = await lookupAddressInfo(params);
  return queues;
}

module.exports = {
  lookupQueuesByAddress,
  lookupAddressInfo,
  parseQueuesFromHtml,
  parseEventsFromHtml,
  stripAddressDecorations,
};
