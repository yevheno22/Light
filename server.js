'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { parseHoeHtml } = require('./parser');
const { lookupQueuesByAddress } = require('./address-lookup');
const dozor = require('./dozor');
const rozklad = require('./rozklad');

const PORT = Number(process.env.PORT) || 3000;
const SOURCE_URL = 'https://hoe.com.ua/page/pogodinni-vidkljuchennja';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

let cache = {
  data: null,
  fetchedAt: 0,
  error: null,
};

async function fetchSchedule(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cache.data && now - cache.fetchedAt < CACHE_TTL_MS) {
    return {
      ...cache.data,
      fetchedAt: new Date(cache.fetchedAt).toISOString(),
      cached: true,
      stale: false,
      error: null,
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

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
      throw new Error('Не вдалося знайти жодного графіка на сторінці hoe.com.ua');
    }

    cache = {
      data: parsed,
      fetchedAt: now,
      error: null,
    };

    return {
      ...parsed,
      fetchedAt: new Date(now).toISOString(),
      cached: false,
      stale: false,
      error: null,
    };
  } catch (err) {
    if (cache.data) {
      return {
        ...cache.data,
        fetchedAt: new Date(cache.fetchedAt).toISOString(),
        cached: true,
        stale: true,
        error: err.message,
      };
    }
    throw err;
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);

  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.code === 'ENOENT' ? 'Not Found' : 'Internal Server Error');
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    });
    res.end(content);
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/api/schedule') {
      const force = url.searchParams.get('refresh') === '1';
      try {
        const data = await fetchSchedule(force);
        sendJson(res, 200, data);
      } catch (err) {
        sendJson(res, 502, {
          error: `Помилка отримання даних з hoe.com.ua: ${err.message}`,
          sourceUrl: SOURCE_URL,
        });
      }
      return;
    }

    if (url.pathname === '/api/lookup') {
      const settlement = url.searchParams.get('settlement');
      const street = url.searchParams.get('street');
      const house = url.searchParams.get('house');
      try {
        const queues = await lookupQueuesByAddress({ settlement, street, house });
        sendJson(res, 200, { queues });
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }

    if (url.pathname === '/api/dozor/routes') {
      try {
        const routes = await dozor.getRoutes();
        sendJson(res, 200, {
          routes: routes.map((r) => ({ id: r.id, shortName: r.shortName, name: r.name })),
        });
      } catch (err) {
        sendJson(res, 502, { error: err.message });
      }
      return;
    }

    if (url.pathname === '/api/dozor/route') {
      const q = url.searchParams.get('q') || '54';
      try {
        const route = await dozor.getRouteByQuery(q);
        if (!route) {
          sendJson(res, 404, { error: `Маршрут "${q}" не знайдено` });
          return;
        }
        const live = await dozor.getLiveVehicles(route.id);
        sendJson(res, 200, { route, live });
      } catch (err) {
        sendJson(res, 502, { error: err.message });
      }
      return;
    }

    if (url.pathname === '/api/dozor/live') {
      const routeId = url.searchParams.get('routeId') || '1503';
      try {
        const live = await dozor.getLiveVehicles(routeId);
        sendJson(res, 200, live);
      } catch (err) {
        sendJson(res, 502, { error: err.message });
      }
      return;
    }

    if (url.pathname === '/api/dozor/arrival') {
      const stopId = url.searchParams.get('stopId');
      if (!stopId) {
        sendJson(res, 400, { error: 'Missing stopId' });
        return;
      }
      try {
        const data = await dozor.getStopArrivals(stopId);
        sendJson(res, 200, data);
      } catch (err) {
        sendJson(res, 502, { error: err.message });
      }
      return;
    }

    if (url.pathname === '/api/rozklad/route') {
      const q = url.searchParams.get('q') || '54';
      try {
        const schedule = await rozklad.getScheduleForRoute(q);
        if (!schedule) {
          sendJson(res, 404, { error: `Розклад для маршруту "${q}" не знайдено` });
          return;
        }
        sendJson(res, 200, schedule);
      } catch (err) {
        sendJson(res, 502, { error: err.message });
      }
      return;
    }

    if (url.pathname === '/api/health') {
      sendJson(res, 200, { ok: true, time: new Date().toISOString() });
      return;
    }

    serveStatic(url.pathname, res);
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Light schedule server running at http://127.0.0.1:${PORT}`);
  });
}

module.exports = { createServer, fetchSchedule };
