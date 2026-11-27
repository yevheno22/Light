'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseHoeHtml } = require('./parser');

const SOURCE_URL = 'https://hoe.com.ua/page/pogodinni-vidkljuchennja';
const OUT_FILE = path.join(__dirname, 'public', 'data', 'schedule.json');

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

  const payload = {
    ...parsed,
    fetchedAt: new Date().toISOString(),
    cached: false,
    stale: false,
    error: null,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`Saved ${parsed.days.length} day(s) to ${OUT_FILE}`);
}

main().catch((err) => {
  console.error('build-static failed:', err.message);
  process.exit(1);
});
