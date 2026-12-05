'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHoeHtml, computeLightIntervals, SUBQUEUES } = require('./parser');
const { parseQueuesFromHtml, parseEventsFromHtml, stripAddressDecorations } = require('./address-lookup');
const { createServer } = require('./server');

test('computeLightIntervals handles empty and overlapping intervals', () => {
  const fullDay = computeLightIntervals([]);
  assert.deepEqual(fullDay, [{ start: '00:00', end: '24:00', startMin: 0, endMin: 1440 }]);

  const on = computeLightIntervals([
    { start: '12:00', end: '15:00', startMin: 720, endMin: 900 },
    { start: '06:00', end: '09:00', startMin: 360, endMin: 540 },
    { start: '08:00', end: '10:00', startMin: 480, endMin: 600 },
  ]);

  assert.deepEqual(
    on.map((x) => `${x.start}-${x.end}`),
    ['00:00-06:00', '10:00-12:00', '15:00-24:00']
  );
});

test('parseQueuesFromHtml extracts multiple GPV subqueues', () => {
  const sample = `
    <p>У разі застосування графіка погодинних відключень (ГПВ) ваша адреса відноситься до підчерги: 1.1, 4.1</p>
    <p>У разі застосування графіка аварійних відключень (ГАВ) ваша адреса відноситься до черги: 2</p>
  `;
  assert.deepEqual(parseQueuesFromHtml(sample), ['1.1', '4.1']);
});

test('parseEventsFromHtml parses emergency and planned shutdown rows', () => {
  const html = `
    <table class="table-post-list table-shutdowns">
      <tbody>
        <tr>
          <td>Аварійні</td>
          <td>Аварійне</td>
          <td class="text-center">1.1</td>
          <td class="text-center">-</td>
          <td class="text-right">03.12.2026 17:31</td>
          <td class="text-right">03.12.2026 23:31</td>
        </tr>
        <tr>
          <td>Планові</td>
          <td>Планове</td>
          <td class="text-center">5.2</td>
          <td class="text-center">-</td>
          <td class="text-right">04.12.2026 09:00</td>
          <td class="text-right">04.12.2026 17:00</td>
        </tr>
      </tbody>
    </table>
  `;
  const events = parseEventsFromHtml(html);
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], {
    workType: 'Аварійні',
    outageType: 'Аварійне',
    queueGpv: '1.1',
    queueGav: '',
    startDisplay: '03.12.2026 17:31',
    endDisplay: '03.12.2026 23:31',
    isEmergency: true,
  });
  assert.equal(events[1].isEmergency, false);
  assert.equal(events[1].queueGpv, '5.2');
});

test('stripAddressDecorations strips prefixes and parentheticals', () => {
  assert.equal(stripAddressDecorations('м. Тестове (Тестова громада)'), 'Тестове');
  assert.equal(stripAddressDecorations('вул. Центральна'), 'Центральна');
});

test('parseHoeHtml parses real hoe.com.ua snapshot accurately', () => {
  const snapshotPath = path.join(
    'C:\\Users\\admin\\.gemini\\antigravity\\brain\\1cbafa13-5bd7-44d3-b3a6-60c31ebd6460\\scratch\\hoe_page.html'
  );
  const html = fs.readFileSync(snapshotPath, 'utf8');
  const parsed = parseHoeHtml(html);

  assert.equal(parsed.days.length, 3);
  assert.deepEqual(
    parsed.days.map((d) => d.date),
    ['2026-11-26', '2026-11-27', '2026-11-28']
  );

  // 26.11.2026 has an updated block (23:40) above the original one; verify we took the updated one
  const day26 = parsed.days.find((d) => d.date === '2026-11-26');
  assert.equal(day26.isUpdated, true);
  assert.equal(day26.updatedAtText, '23:40');
  assert.equal(day26.queues['1.1'].off[0].start, '00:00');
  assert.equal(day26.queues['1.1'].off[0].end, '02:00');

  // Verify every day and subqueue totals 1440 minutes
  for (const day of parsed.days) {
    for (const sq of SUBQUEUES) {
      const q = day.queues[sq];
      assert.ok(q, `Missing subqueue ${sq} on ${day.date}`);
      const offMin = q.off.reduce((s, x) => s + (x.endMin - x.startMin), 0);
      const onMin = q.on.reduce((s, x) => s + (x.endMin - x.startMin), 0);
      assert.equal(offMin + onMin, 1440, `Total minutes mismatch on ${day.date} ${sq}`);
    }
  }
});

test('parseHoeHtml supports Ukrainian month-name dates and prepositions in updated time', () => {
  const sampleHtml = `
    <div class="post">
      <p>За розпорядженням НЕК «Укренерго» оновлено графік погодинних відключень (ГПВ) на 5 грудня (оновлено з 15:00):</p>
      <p>Підчерга 1.1 – 15:00-18:00; 22:00-24:00.</p>
      <p>Підчерга 4.1 – 13:00-15:00; 20:00-23:00.</p>
      <hr />
      <p>За розпорядженням НЕК «Укренерго» 05.12.2026 р. будуть застосовані ГПВ.</p>
      <p>Підчерга 1.1 – 16:00-18:00.</p>
      <p>Підчерга 4.1 – 20:00-22:00.</p>
    </div>
    <div class="content-sidebar"></div>
  `;
  const parsed = parseHoeHtml(sampleHtml);
  const currentYear = new Date().getFullYear();
  assert.equal(parsed.days.length, 1);
  const day = parsed.days[0];
  assert.equal(day.date, `${currentYear}-12-05`);
  assert.equal(day.dateDisplay, `05.12.${currentYear}`);
  assert.equal(day.isUpdated, true);
  assert.equal(day.updatedAtText, '15:00');
  assert.deepEqual(
    day.queues['1.1'].off.map((x) => `${x.start}-${x.end}`),
    ['15:00-18:00', '22:00-24:00']
  );
  assert.deepEqual(
    day.queues['4.1'].off.map((x) => `${x.start}-${x.end}`),
    ['13:00-15:00', '20:00-23:00']
  );
});

test('HTTP server serves static assets and health endpoint', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);

    const indexRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(indexRes.status, 200);
    const indexHtml = await indexRes.text();
    assert.ok(indexHtml.includes('Графік відключень світла'));

    const cssRes = await fetch(`http://127.0.0.1:${port}/styles.css`);
    assert.equal(cssRes.status, 200);

    const jsRes = await fetch(`http://127.0.0.1:${port}/app.js`);
    assert.equal(jsRes.status, 200);

    const manifestRes = await fetch(`http://127.0.0.1:${port}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    assert.ok((manifestRes.headers.get('content-type') || '').includes('application/manifest+json'));

    const swRes = await fetch(`http://127.0.0.1:${port}/sw.js`);
    assert.equal(swRes.status, 200);

    const iconRes = await fetch(`http://127.0.0.1:${port}/icon.svg`);
    assert.equal(iconRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
