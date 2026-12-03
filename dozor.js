'use strict';

const DOZOR_CITY_URL = 'https://www.city.dozor.tech/ua/khmelnyckyi/city';
const DOZOR_DATA_URL = 'https://www.city.dozor.tech/data';

let sessionCookie = '';
let cookieFetchedAt = 0;
let routesCache = null;
let routesFetchedAt = 0;

const COOKIE_TTL_MS = 10 * 60 * 1000;
const ROUTES_TTL_MS = 30 * 60 * 1000;

async function ensureSessionCookie(force = false) {
  const now = Date.now();
  if (!force && sessionCookie && now - cookieFetchedAt < COOKIE_TTL_MS) {
    return sessionCookie;
  }

  const res = await fetch(DOZOR_CITY_URL, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
  });
  if (!res.ok) {
    throw new Error(`DozoR session HTTP ${res.status}`);
  }

  const rawCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (rawCookies.length > 0) {
    sessionCookie = rawCookies.map((c) => c.split(';')[0]).join('; ');
  } else {
    const single = res.headers.get('set-cookie');
    if (single) sessionCookie = single.split(';')[0];
  }

  cookieFetchedAt = now;
  return sessionCookie;
}

async function fetchDozorJson(query) {
  const cookie = await ensureSessionCookie();
  const res = await fetch(`${DOZOR_DATA_URL}${query}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: DOZOR_CITY_URL,
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });

  if (!res.ok) {
    throw new Error(`DozoR data HTTP ${res.status}`);
  }
  return await res.json();
}

async function getRoutes(force = false) {
  const now = Date.now();
  if (!force && routesCache && now - routesFetchedAt < ROUTES_TTL_MS) {
    return routesCache;
  }

  const json = await fetchDozorJson('?t=1');
  const rawRoutes = Array.isArray(json.data) ? json.data : Object.values(json.data || {});

  routesCache = rawRoutes.map((r) => ({
    id: r.id,
    shortName: String(r.sNm || ''),
    name: Array.isArray(r.nm) ? (r.nm[0] || '') : String(r.nm || ''),
    price: r.prc || null,
    stops: (r.zns || []).map((z) => ({
      id: z.id,
      name: Array.isArray(z.nm) ? (z.nm[0] || '') : String(z.nm || ''),
      lat: z.pt?.lat || z.ctr?.lat,
      lng: z.pt?.lng || z.ctr?.lng,
    })),
    lines: (r.lns || []).map((l) => (l.pts || []).map((p) => [p.lat, p.lng])),
    schedule: r.shd || null,
  }));

  routesFetchedAt = now;
  return routesCache;
}

async function getRouteByQuery(query = '54') {
  const routes = await getRoutes();
  const q = String(query).trim();
  return (
    routes.find((r) => String(r.id) === q) ||
    routes.find((r) => r.shortName === q) ||
    routes.find((r) => r.shortName.includes(q) || r.name.includes(q)) ||
    null
  );
}

async function getLiveVehicles(routeId) {
  const json = await fetchDozorJson(`?t=2&p=${encodeURIComponent(routeId)}`);
  const list = Array.isArray(json.data) ? json.data : [];
  const vehicles = [];

  for (const item of list) {
    if (Array.isArray(item.dvs)) {
      for (const dv of item.dvs) {
        vehicles.push({
          id: dv.id,
          name: dv.gNb || dv.nm || '',
          lat: dv.loc?.lat,
          lng: dv.loc?.lng,
          speed: dv.spd ?? null,
          azimuth: dv.azi ?? null,
          routeId: item.rId || routeId,
        });
      }
    } else if (item.loc) {
      vehicles.push({
        id: item.id,
        name: item.gNb || item.nm || '',
        lat: item.loc.lat,
        lng: item.loc.lng,
        speed: item.spd ?? null,
        azimuth: item.azi ?? null,
        routeId,
      });
    }
  }

  return {
    routeId,
    count: vehicles.length,
    vehicles,
    fetchedAt: new Date().toISOString(),
  };
}

async function getStopArrivals(stopId) {
  const routes = await getRoutes();
  const routeById = new Map(routes.map((r) => [r.id, r]));
  const json = await fetchDozorJson(`?t=3&p=${encodeURIComponent(stopId)}`);
  const d = json.data || {};
  const raw = [...(d.a1 || []), ...(d.a2 || []), ...(d.a3 || [])];

  const arrivals = raw.map((item) => {
    const r = routeById.get(item.rId);
    return {
      routeId: item.rId,
      shortName: r ? r.shortName : String(item.rId),
      routeName: r ? r.name : '',
      timeText: String(item.t || ''),
      deviceId: item.dId || null,
    };
  });

  return {
    stopId,
    arrivals,
    fetchedAt: new Date().toISOString(),
  };
}

module.exports = {
  getRoutes,
  getRouteByQuery,
  getLiveVehicles,
  getStopArrivals,
};
