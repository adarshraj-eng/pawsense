// Care reminders and journal statistics, all computed from local logs and readings.
import { SPECIES } from './species.js';

const DAY = 864e5;

export function lastLog(logs, petId, type) {
  let last = null;
  for (const l of logs) if (l.petId === petId && l.t === type && (last === null || l.ts > last)) last = l.ts;
  return last;
}

export function computeReminders({ pet, logs, readings, settings = {}, now = Date.now() }) {
  const care = SPECIES[pet.sp].care;
  const hasAny = logs.some((l) => l.petId === pet.id);
  const restless = readings.filter(
    (r) => r.petId === pet.id && now - r.ts < 7 * DAY && ['lonely', 'stress', 'alert', 'fear'].includes(r.result.mood)
  ).length;
  const out = [];
  care.forEach((c, i) => {
    const last = lastLog(logs, pet.id, c.t);
    const every = i === 0 ? settings.primaryDays || c.every : c.every;
    if (last === null) {
      if (i === 0 && !hasAny) {
        out.push({ id: c.t, type: c.t, icon: c.icon, severity: 0.5, text: `Log ${pet.name}'s first ${c.label.toLowerCase()} to start getting care reminders.`, action: 'Log ' + c.label.toLowerCase() });
      }
      return;
    }
    const age = (now - last) / DAY;
    if (age >= every) {
      let text = `No ${c.label.toLowerCase()} logged in ${Math.floor(age)} day${Math.floor(age) === 1 ? '' : 's'}.`;
      if (i === 0 && restless >= 2) text += ` ${pet.name} has sounded restless lately.`;
      out.push({ id: c.t, type: c.t, icon: c.icon, severity: age / every, text, action: 'Log ' + c.label.toLowerCase() });
    }
  });
  return out.sort((a, b) => b.severity - a.severity);
}

const startOfDay = (ts) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export function weekCounts(readings, petId, now = Date.now()) {
  const today = startOfDay(now);
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const day = today - i * DAY;
    const n = readings.filter((r) => r.petId === petId && r.ts >= day && r.ts < day + DAY).length;
    out.push({ day, label: ['S', 'M', 'T', 'W', 'T', 'F', 'S'][new Date(day).getDay()], count: n, today: i === 0 });
  }
  return out;
}

export function moodShare(readings, petId, days = 30, now = Date.now()) {
  const counts = {};
  let total = 0;
  for (const r of readings) {
    if (r.petId === petId && now - r.ts < days * DAY) {
      counts[r.result.mood] = (counts[r.result.mood] || 0) + 1;
      total++;
    }
  }
  return {
    total,
    list: Object.entries(counts)
      .map(([mood, n]) => ({ mood, n, pct: Math.round((n / total) * 100) }))
      .sort((a, b) => b.n - a.n),
  };
}

export function streakDays(readings, logs, petId, now = Date.now()) {
  const days = new Set();
  for (const r of readings) if (r.petId === petId) days.add(startOfDay(r.ts));
  for (const l of logs) if (l.petId === petId) days.add(startOfDay(l.ts));
  let d = startOfDay(now);
  if (!days.has(d)) d -= DAY; // today not done yet: streak can still be alive from yesterday
  let n = 0;
  while (days.has(d)) {
    n++;
    d -= DAY;
  }
  return n;
}

const hourLabel = (h) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;

export function insights({ pet, readings, logs, now = Date.now() }) {
  const out = [];
  const mine = readings.filter((r) => r.petId === pet.id);
  if (mine.length < 3) {
    out.push(`Record a few more sounds and I will start spotting patterns in ${pet.name}'s day.`);
    return out;
  }
  const recent = mine.filter((r) => now - r.ts < 30 * DAY);
  const hours = {};
  for (const r of recent) {
    const h = new Date(r.ts).getHours();
    hours[h] = (hours[h] || 0) + 1;
  }
  const bh = Object.entries(hours).sort((a, b) => b[1] - a[1])[0];
  if (bh && bh[1] >= 3) out.push(`${pet.name} is most vocal around ${hourLabel(Number(bh[0]))}.`);
  const share = moodShare(readings, pet.id, 30, now);
  if (share.list[0]) {
    const name = SPECIES[pet.sp].moods[share.list[0].mood].name.toLowerCase();
    out.push(`Your most common reading this month is "${name}" (${share.list[0].pct}%).`);
  }
  const confirmed = mine.filter((r) => r.feedback).length;
  if (confirmed) out.push(`You have confirmed ${confirmed} reading${confirmed > 1 ? 's' : ''}, so I know ${pet.name} a little better each time.`);
  const wk = weekCounts(readings, pet.id, now);
  const prev = mine.filter((r) => now - r.ts >= 7 * DAY && now - r.ts < 14 * DAY).length;
  const cur = wk.reduce((a, d) => a + d.count, 0);
  if (prev >= 3 && cur >= prev * 1.5) out.push(`${pet.name} has been recording more sounds than last week (${cur} against ${prev}).`);
  return out;
}

export function weekCareCounts(logs, petId, now = Date.now()) {
  const c = {};
  for (const l of logs) if (l.petId === petId && now - l.ts < 7 * DAY) c[l.t] = (c[l.t] || 0) + 1;
  return c;
}
