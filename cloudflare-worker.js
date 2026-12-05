// Cloudflare Worker for Khmelnytskyi Power Outage Schedule & DozoR Transport Proxy
// Deploy via Cloudflare Dashboard -> Workers & Pages -> Create Worker -> Paste this code.
// Optional Secrets (Environment Variables -> Encrypt):
//   HOE_SETTLEMENT, HOE_STREET, HOE_HOUSE
//   HOE_KAM_SETTLEMENT, HOE_KAM_STREET, HOE_KAM_HOUSE

const HOE_SCHEDULE_URL = 'https://hoe.com.ua/page/pogodinni-vidkljuchennja';
const HOE_BASE_URL = 'https://hoe.com.ua';
const DOZOR_CITY_URL = 'https://www.city.dozor.tech/ua/khmelnyckyi/city';
const DOZOR_DATA_URL = 'https://www.city.dozor.tech/data';
const ROZKLAD_BASE = 'https://khm.rozklad.in.ua';

const SUBQUEUES = [
  '1.1', '1.2', '2.1', '2.2', '3.1', '3.2',
  '4.1', '4.2', '5.1', '5.2', '6.1', '6.2',
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data, status = 200, maxAgeSec = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAgeSec > 0 ? `public, max-age=${maxAgeSec}` : 'no-store',
      ...CORS_HEADERS,
    },
  });
}

// --- HOE Schedule Parser ---
function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/gi, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/\u00a0/g, ' ');
}

function htmlToPlainText(htmlFragment) {
  return decodeHtmlEntities(
    htmlFragment
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<\/div>/gi, '\n')
      .replace(/<\/li>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function normalizeTime(timeStr) {
  const [h, m] = timeStr.split(':');
  return `${h.padStart(2, '0')}:${m}`;
}

function timeToMinutes(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function mergeIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a.startMin - b.startMin);
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.startMin <= prev.endMin) {
      prev.endMin = Math.max(prev.endMin, curr.endMin);
      prev.end = minutesToTime(prev.endMin);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function computeLightIntervals(offIntervals) {
  const mergedOff = mergeIntervals(offIntervals);
  const on = [];
  let cursor = 0;
  for (const off of mergedOff) {
    if (off.startMin > cursor) {
      on.push({
        start: minutesToTime(cursor),
        end: minutesToTime(off.startMin),
        startMin: cursor,
        endMin: off.startMin,
      });
    }
    cursor = Math.max(cursor, off.endMin);
  }
  if (cursor < 1440) {
    on.push({ start: minutesToTime(cursor), end: '24:00', startMin: cursor, endMin: 1440 });
  }
  return on;
}

const UK_MONTHS = {
  'січня': 1,
  'лютого': 2,
  'березня': 3,
  'квітня': 4,
  'травня': 5,
  'червня': 6,
  'липня': 7,
  'серпня': 8,
  'вересня': 9,
  'жовтня': 10,
  'листопада': 11,
  'грудня': 12,
};

function extractDateFromText(text, refDate = new Date()) {
  const numMatch = text.match(/(\d{1,2})\.(\d{2})\.(\d{4})/);
  if (numMatch) {
    const dd = numMatch[1].padStart(2, '0');
    const mm = numMatch[2];
    const yyyy = numMatch[3];
    return {
      dateDisplay: `${dd}.${mm}.${yyyy}`,
      dateIso: `${yyyy}-${mm}-${dd}`,
    };
  }

  const wordMatch = text.match(
    /(\d{1,2})\s+(січня|лютого|березня|квітня|травня|червня|липня|серпня|вересня|жовтня|листопада|грудня)(?:\s+(\d{4}))?/i
  );
  if (wordMatch) {
    const dayNum = Number(wordMatch[1]);
    const monthNum = UK_MONTHS[wordMatch[2].toLowerCase()];
    if (dayNum >= 1 && dayNum <= 31 && monthNum) {
      let year = wordMatch[3] ? Number(wordMatch[3]) : refDate.getFullYear();
      if (!wordMatch[3]) {
        const refMonth = refDate.getMonth() + 1;
        if (monthNum === 1 && refMonth === 12) year += 1;
        else if (monthNum === 12 && refMonth === 1) year -= 1;
      }
      const dd = String(dayNum).padStart(2, '0');
      const mm = String(monthNum).padStart(2, '0');
      return {
        dateDisplay: `${dd}.${mm}.${year}`,
        dateIso: `${year}-${mm}-${dd}`,
      };
    }
  }

  return null;
}

function parseHoeHtml(html) {
  const postStart = html.indexOf('<div class="post">');
  const sidebarStart = html.indexOf('<div class="content-sidebar"', postStart > -1 ? postStart : 0);
  const content =
    postStart !== -1 ? html.slice(postStart, sidebarStart !== -1 ? sidebarStart : undefined) : html;

  const byDate = new Map();
  for (const section of content.split(/<hr\s*\/?>/i)) {
    const text = htmlToPlainText(section);
    const dateInfo = extractDateFromText(text);
    if (!dateInfo) continue;

    const { dateDisplay, dateIso } = dateInfo;
    const lines = text.split('\n');
    const queues = {};

    for (const line of lines) {
      const qm = line.match(/Підчерга\s+(\d+\.\d+)\s*[–\-—:]\s*(.+)/i);
      if (!qm) continue;
      const intervals = [];
      const timeRegex = /(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/g;
      let m;
      while ((m = timeRegex.exec(qm[2])) !== null) {
        const start = normalizeTime(m[1]);
        const end = normalizeTime(m[2]);
        const startMin = timeToMinutes(start);
        const endMin = timeToMinutes(end);
        if (endMin > startMin && startMin >= 0 && endMin <= 1440) {
          intervals.push({ start, end, startMin, endMin });
        }
      }
      queues[qm[1]] = { off: mergeIntervals(intervals), on: computeLightIntervals(intervals) };
    }

    if (Object.keys(queues).length === 0) continue;
    for (const sq of SUBQUEUES) {
      if (!queues[sq]) queues[sq] = { off: [], on: computeLightIntervals([]) };
    }

    const updatedMatch = text.match(/оновлено(?:\s+(?:з|на|о|від))?\s+(\d{1,2}:\d{2})/i);
    if (!byDate.has(dateIso)) {
      byDate.set(dateIso, {
        date: dateIso,
        dateDisplay,
        isUpdated: /оновлено/i.test(lines[0] || text),
        updatedAtText: updatedMatch ? normalizeTime(updatedMatch[1]) : null,
        header: lines[0] || '',
        queues,
      });
    }
  }

  return {
    sourceUrl: HOE_SCHEDULE_URL,
    subqueues: SUBQUEUES,
    days: Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

// --- HOE Address Lookup ---
function normalizeStr(str) {
  return String(str || '').toLowerCase().replace(/['`ʼ’]/g, "'").replace(/\s+/g, ' ').trim();
}

function stripAddressDecorations(str) {
  return String(str || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(?:^|\s)(?:м|с|смт|село|місто|вул|вулиця|пров|провулок|просп|проспект|бульв|бульвар|пл|площа|наб|набережна|туп|тупик)\.?\s+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestMatch(items, query) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const q = normalizeStr(query);
  return (
    items.find((i) => normalizeStr(i.text) === q) ||
    items.find((i) => normalizeStr(i.text).startsWith(q)) ||
    items.find((i) => normalizeStr(i.text).includes(q)) ||
    items[0]
  );
}

async function hoeXhrJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `${HOE_BASE_URL}/shutdown/queue`,
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function queryWithFallback(buildUrl, rawQuery) {
  const candidates = [rawQuery];
  const cleaned = stripAddressDecorations(rawQuery);
  if (cleaned && normalizeStr(cleaned) !== normalizeStr(rawQuery)) candidates.push(cleaned);

  const expanded = [];
  for (const c of candidates) {
    expanded.push(c);
    if (c.includes("'")) expanded.push(c.replace(/'/g, '’'));
    if (c.includes('’')) expanded.push(c.replace(/’/g, "'"));
  }

  let last = [];
  for (const term of expanded) {
    const res = await hoeXhrJson(buildUrl(term));
    if (Array.isArray(res) && res.length > 0) return res;
    last = res;
  }
  return last;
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

async function lookupAddressInfo(settlement, street, house) {
  if (!settlement || !street || !house) return { queues: [], events: [] };
  try {
    const settlements = await queryWithFallback(
      (q) => `${HOE_BASE_URL}/settlements?term=${encodeURIComponent(q)}`,
      settlement
    );
    const sMatch = pickBestMatch(settlements, settlement);
    if (!sMatch) return { queues: [], events: [] };

    const streets = await queryWithFallback(
      (q) => `${HOE_BASE_URL}/streets/${encodeURIComponent(sMatch.id)}?term=${encodeURIComponent(q)}`,
      street
    );
    const stMatch = pickBestMatch(streets, street);
    if (!stMatch) return { queues: [], events: [] };

    const body = new URLSearchParams({ streetId: String(stMatch.id), house: String(house) }).toString();
    const postHeaders = {
      'User-Agent': 'Mozilla/5.0',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
    };

    const [queuesRes, eventsRes] = await Promise.all([
      fetch(`${HOE_BASE_URL}/shutdown-queues`, {
        method: 'POST',
        headers: { ...postHeaders, Referer: `${HOE_BASE_URL}/shutdown/queue` },
        body,
      }),
      fetch(`${HOE_BASE_URL}/shutdown-events`, {
        method: 'POST',
        headers: { ...postHeaders, Referer: `${HOE_BASE_URL}/shutdown/new` },
        body,
      }).catch(() => null),
    ]);

    const html = await queuesRes.text();
    const clean = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const gpv = clean.match(/ГПВ[^:]*:\s*([0-9.,\s]+)/i);
    const queues = Array.from(new Set((gpv ? gpv[1] : clean).match(/\b\d+\.\d+\b/g) || []));

    const eventsHtml = eventsRes && eventsRes.ok ? await eventsRes.text() : '';
    const events = parseEventsFromHtml(eventsHtml);
    return { queues, events };
  } catch {
    return { queues: [], events: [] };
  }
}

// --- DozoR Proxy ---
async function fetchDozorWithSession(query) {
  const cityRes = await fetch(DOZOR_CITY_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const setCookie = cityRes.headers.get('set-cookie') || '';
  const cookie = setCookie
    .split(/,(?=[^;]+=[^;]+)/)
    .map((c) => c.split(';')[0].trim())
    .join('; ');

  const res = await fetch(`${DOZOR_DATA_URL}${query}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: DOZOR_CITY_URL,
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  if (!res.ok) throw new Error(`DozoR HTTP ${res.status}`);
  return await res.json();
}

// --- Rozklad Parser ---
function parseRozkladTable(tableHtml) {
  const rows = [...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const byHour = [];
  const times = [];
  for (const rowMatch of rows) {
    const cells = [...rowMatch[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)]
      .map((c) => decodeHtmlEntities(c[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (cells.length < 2) continue;
    const hourNum = Number(cells[0]);
    if (!Number.isInteger(hourNum) || hourNum < 0 || hourNum > 23) continue;
    const mins = cells.slice(1).filter((v) => /^\d{1,2}$/.test(v)).map((v) => v.padStart(2, '0'));
    if (!mins.length) continue;
    const hourStr = String(hourNum).padStart(2, '0');
    byHour.push({ hour: hourStr, minutes: mins });
    for (const min of mins) times.push(`${hourStr}:${min}`);
  }
  return { byHour, times };
}

function extractRozkladPage(html) {
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => parseRozkladTable(m[1]));
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() : '';
  const revMatch = html.match(/js-sort-route[^>]*GetSchedule\((\d+),/i);
  return {
    title,
    reverseId: revMatch ? revMatch[1] : null,
    workdays: tables[0] || { byHour: [], times: [] },
    weekends: tables[1] || tables[0] || { byHour: [], times: [] },
  };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    try {
      if (url.pathname === '/schedule') {
        const res = await fetch(HOE_SCHEDULE_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!res.ok) throw new Error(`HOE HTTP ${res.status}`);
        const html = await res.text();
        const parsed = parseHoeHtml(html);

        const [defaultInfo, altInfo] = await Promise.all([
          lookupAddressInfo(env.HOE_SETTLEMENT, env.HOE_STREET, env.HOE_HOUSE),
          lookupAddressInfo(env.HOE_KAM_SETTLEMENT, env.HOE_KAM_STREET, env.HOE_KAM_HOUSE),
        ]);

        return jsonResponse({
          ...parsed,
          defaultQueues: defaultInfo.queues,
          altQueues: altInfo.queues,
          defaultEvents: defaultInfo.events,
          altEvents: altInfo.events,
          fetchedAt: new Date().toISOString(),
          cached: false,
          stale: false,
          error: null,
        });
      }

      if (url.pathname === '/dozor/routes') {
        const json = await fetchDozorWithSession('?t=1');
        const raw = Array.isArray(json.data) ? json.data : Object.values(json.data || {});
        return jsonResponse({
          routes: raw.map((r) => ({
            id: r.id,
            shortName: String(r.sNm || ''),
            name: Array.isArray(r.nm) ? (r.nm[0] || '') : String(r.nm || ''),
          })),
        }, 200, 600);
      }

      if (url.pathname === '/dozor/route') {
        const q = String(url.searchParams.get('q') || '54').trim();
        const json = await fetchDozorWithSession('?t=1');
        const raw = Array.isArray(json.data) ? json.data : Object.values(json.data || {});
        const found = raw.find((r) => String(r.id) === q || String(r.sNm) === q);
        if (!found) return jsonResponse({ error: 'Route not found' }, 404);

        const route = {
          id: found.id,
          shortName: String(found.sNm || ''),
          name: Array.isArray(found.nm) ? (found.nm[0] || '') : String(found.nm || ''),
          price: found.prc || null,
          stops: (found.zns || []).map((z) => ({
            id: z.id,
            name: Array.isArray(z.nm) ? (z.nm[0] || '') : String(z.nm || ''),
            lat: z.pt?.lat || z.ctr?.lat,
            lng: z.pt?.lng || z.ctr?.lng,
          })),
          lines: (found.lns || []).map((l) => (l.pts || []).map((p) => [p.lat, p.lng])),
          schedule: found.shd || null,
        };

        const liveJson = await fetchDozorWithSession(`?t=2&p=${encodeURIComponent(route.id)}`);
        const vehicles = [];
        for (const item of (liveJson.data || [])) {
          if (Array.isArray(item.dvs)) {
            for (const dv of item.dvs) {
              vehicles.push({ id: dv.id, name: dv.gNb || dv.nm || '', lat: dv.loc?.lat, lng: dv.loc?.lng, speed: dv.spd ?? null, azimuth: dv.azi ?? null });
            }
          } else if (item.loc) {
            vehicles.push({ id: item.id, name: item.gNb || item.nm || '', lat: item.loc.lat, lng: item.loc.lng, speed: item.spd ?? null, azimuth: item.azi ?? null });
          }
        }
        return jsonResponse({ route, live: { routeId: route.id, count: vehicles.length, vehicles, fetchedAt: new Date().toISOString() } });
      }

      if (url.pathname === '/dozor/live') {
        const routeId = url.searchParams.get('routeId') || '1503';
        const liveJson = await fetchDozorWithSession(`?t=2&p=${encodeURIComponent(routeId)}`);
        const vehicles = [];
        for (const item of (liveJson.data || [])) {
          if (Array.isArray(item.dvs)) {
            for (const dv of item.dvs) {
              vehicles.push({ id: dv.id, name: dv.gNb || dv.nm || '', lat: dv.loc?.lat, lng: dv.loc?.lng, speed: dv.spd ?? null, azimuth: dv.azi ?? null });
            }
          } else if (item.loc) {
            vehicles.push({ id: item.id, name: item.gNb || item.nm || '', lat: item.loc.lat, lng: item.loc.lng, speed: item.spd ?? null, azimuth: item.azi ?? null });
          }
        }
        return jsonResponse({ routeId, count: vehicles.length, vehicles, fetchedAt: new Date().toISOString() });
      }

      if (url.pathname === '/dozor/arrival') {
        const stopId = url.searchParams.get('stopId');
        if (!stopId) return jsonResponse({ error: 'Missing stopId' }, 400);
        const [routesJson, arrJson] = await Promise.all([
          fetchDozorWithSession('?t=1'),
          fetchDozorWithSession(`?t=3&p=${encodeURIComponent(stopId)}`),
        ]);
        const rawRoutes = Array.isArray(routesJson.data) ? routesJson.data : Object.values(routesJson.data || {});
        const byId = new Map(rawRoutes.map((r) => [r.id, r]));
        const d = arrJson.data || {};
        const arrivals = [...(d.a1 || []), ...(d.a2 || []), ...(d.a3 || [])].map((item) => {
          const r = byId.get(item.rId);
          return {
            routeId: item.rId,
            shortName: r ? String(r.sNm || '') : String(item.rId),
            timeText: String(item.t || ''),
          };
        });
        return jsonResponse({ stopId, arrivals, fetchedAt: new Date().toISOString() });
      }

      if (url.pathname === '/rozklad/route') {
        const q = String(url.searchParams.get('q') || '54').trim();
        const idxHtml = await (await fetch(`${ROZKLAD_BASE}/`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
        const regex = /<a[^>]+href=["'](\/home\/schedule\/\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let matchEntry = null;
        let m;
        while ((m = regex.exec(idxHtml)) !== null) {
          const text = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
          const nm = text.match(/^(\d+[а-яА-Яa-zA-Z]?)\s+(.+)$/);
          if (nm && nm[1] === q) {
            matchEntry = { href: m[1], shortName: nm[1], name: text };
            break;
          }
        }
        if (!matchEntry) return jsonResponse({ error: 'Schedule not found' }, 404);

        const pageHtml = await (await fetch(`${ROZKLAD_BASE}${matchEntry.href}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
        const dir1 = extractRozkladPage(pageHtml);
        const directions = [{ label: dir1.title || matchEntry.name, workdays: dir1.workdays, weekends: dir1.weekends }];

        const curId = matchEntry.href.split('/').pop();
        if (dir1.reverseId && dir1.reverseId !== curId) {
          const revHtml = await (await fetch(`${ROZKLAD_BASE}/home/schedule/${dir1.reverseId}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
          const dir2 = extractRozkladPage(revHtml);
          if (dir2.workdays.times.length > 0 || dir2.weekends.times.length > 0) {
            directions.push({ label: dir2.title || 'Зворотній напрямок', workdays: dir2.workdays, weekends: dir2.weekends });
          }
        }

        return jsonResponse({
          sourceUrl: `${ROZKLAD_BASE}${matchEntry.href}`,
          shortName: matchEntry.shortName,
          name: matchEntry.name,
          directions,
          fetchedAt: new Date().toISOString(),
        }, 200, 1800);
      }

      return jsonResponse({ ok: true, endpoints: ['/schedule', '/dozor/routes', '/dozor/route?q=54', '/dozor/live?routeId=1503', '/dozor/arrival?stopId=...', '/rozklad/route?q=54'] });
    } catch (err) {
      return jsonResponse({ error: err.message }, 502);
    }
  },
};
