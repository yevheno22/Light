'use strict';

const SUBQUEUES = [
  '1.1', '1.2',
  '2.1', '2.2',
  '3.1', '3.2',
  '4.1', '4.2',
  '5.1', '5.2',
  '6.1', '6.2',
];

function decodeHtmlEntities(text) {
  return text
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
    .replace(/\u00a0/g, ' ');
}

function htmlToPlainText(htmlFragment) {
  const withNewlines = htmlFragment
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withNewlines)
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
    on.push({
      start: minutesToTime(cursor),
      end: '24:00',
      startMin: cursor,
      endMin: 1440,
    });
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

function parseSection(sectionHtml) {
  const text = htmlToPlainText(sectionHtml);
  const dateInfo = extractDateFromText(text);
  if (!dateInfo) return null;

  const { dateDisplay, dateIso } = dateInfo;

  const lines = text.split('\n');
  const queues = {};

  for (const line of lines) {
    const queueMatch = line.match(/Підчерга\s+(\d+\.\d+)\s*[–\-—:]\s*(.+)/i);
    if (!queueMatch) continue;

    const queueId = queueMatch[1];
    const rest = queueMatch[2];
    const intervals = [];
    const timeRegex = /(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/g;
    let m;
    while ((m = timeRegex.exec(rest)) !== null) {
      const start = normalizeTime(m[1]);
      const end = normalizeTime(m[2]);
      const startMin = timeToMinutes(start);
      const endMin = timeToMinutes(end);
      if (endMin > startMin && startMin >= 0 && endMin <= 1440) {
        intervals.push({ start, end, startMin, endMin });
      }
    }

    queues[queueId] = {
      off: mergeIntervals(intervals),
      on: computeLightIntervals(intervals),
    };
  }

  if (Object.keys(queues).length === 0) {
    return null;
  }

  // Fill any missing subqueues with full light day so UI stays consistent
  for (const sq of SUBQUEUES) {
    if (!queues[sq]) {
      queues[sq] = {
        off: [],
        on: computeLightIntervals([]),
      };
    }
  }

  const updatedMatch = text.match(/оновлено(?:\s+(?:з|на|о|від))?\s+(\d{1,2}:\d{2})/i);
  const isUpdated = /оновлено/i.test(lines[0] || text);
  const headerLine = lines[0] || '';

  return {
    date: dateIso,
    dateDisplay,
    isUpdated,
    updatedAtText: updatedMatch ? normalizeTime(updatedMatch[1]) : null,
    header: headerLine,
    queues,
  };
}

function parseHoeHtml(html) {
  const postStart = html.indexOf('<div class="post">');
  const sidebarStart = html.indexOf('<div class="content-sidebar"', postStart > -1 ? postStart : 0);
  const content =
    postStart !== -1
      ? html.slice(postStart, sidebarStart !== -1 ? sidebarStart : undefined)
      : html;

  const sections = content.split(/<hr\s*\/?>/i);
  const byDate = new Map();

  for (const section of sections) {
    const parsed = parseSection(section);
    if (!parsed) continue;
    // The page lists the newest/updated schedule for a date at the top,
    // so keep the first occurrence for each date.
    if (!byDate.has(parsed.date)) {
      byDate.set(parsed.date, parsed);
    }
  }

  const days = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));

  return {
    sourceUrl: 'https://hoe.com.ua/page/pogodinni-vidkljuchennja',
    subqueues: SUBQUEUES,
    days,
  };
}

module.exports = {
  SUBQUEUES,
  parseHoeHtml,
  computeLightIntervals,
};
