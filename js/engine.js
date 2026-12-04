// The interpretation engine. Turns sound + motion + body language + your note + the pet's
// history into a ranked reading, with evidence. Learns per pet from feedback.
// It is a transparent rules-and-memory model, not a translator: it gives a best guess and says why.

import { SPECIES, CTX_PATTERNS, HEALTH, chipLabel } from './species.js';

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const MATCH = 0.88; // dictionary card match threshold
export const MEM = 0.85; // confirmed-sample memory threshold

// ---- sound fingerprint similarity -------------------------------------------------
export function similarity(a, b) {
  if (!a || !b) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.b.length; i++) {
    dot += a.b[i] * b.b[i];
    na += a.b[i] * a.b[i];
    nb += b.b[i] * b.b[i];
  }
  const cos = na && nb ? dot / Math.sqrt(na * nb) : 0;
  const sp = 1 - Math.min(1, Math.abs(a.lp - b.lp) / 0.7);
  const sd = 1 - Math.min(1, Math.abs(a.ld - b.ld) / 1.2);
  return clamp(0.7 * cos + 0.15 * sp + 0.15 * sd, 0, 1);
}

// ---- signals ---------------------------------------------------------------------
export function soundSignals(sp, sound) {
  const g = {};
  if (!sound) return g;
  const { hi, lo } = SPECIES[sp].pitch;
  const n = sound.count;
  if (n === 0) g.s_none = 1;
  else if (n === 1) g.s_one = 1;
  else if (n <= 3) g.s_few = 1;
  else g.s_many = 1;
  if (n >= 3 && sound.rate >= 1.5) g.s_rapid = 1;
  if (n > 0) {
    if (sound.meanDur < 0.22) g.s_short = 1;
    if (sound.meanDur > 0.6) g.s_long = 1;
    if (sound.pitch) {
      if (sound.pitch >= hi) g.s_high = 1;
      else if (sound.pitch <= lo) g.s_low = 1;
    }
    if (sound.peak > 0.2) g.s_loud = 1;
    if (sound.peak < 0.05) g.s_soft = 1;
    if (sound.clarity > 0.6) g.s_tonal = 1;
    if (sound.clarity < 0.35) g.s_noisy = 1;
    if (n <= 2 && g.s_high && g.s_short && g.s_loud) g.s_yelp = 1;
  }
  if (sound.purr > 0.35) g.s_purr = 1;
  return g;
}

export function motionSignals(m) {
  const g = {};
  if (!m) return g;
  if (m.activity > 0.55) g.m_high = 1;
  else if (m.activity > 0.2) g.m_mid = 1;
  else g.m_low = 1;
  if (m.pacing > 0.5) g.m_pace = 1;
  if (m.jump > 0.4) g.m_jump = 1;
  return g;
}

export function contextSignals(text) {
  const g = {};
  const hits = [];
  const t = (text || '').toLowerCase();
  if (!t) return { g, hits };
  for (const [sig, re, label] of CTX_PATTERNS) {
    if (re.test(t)) {
      g[sig] = 1;
      hits.push({ sig, label });
    }
  }
  return { g, hits };
}

export function timeSignals(hour) {
  const g = {};
  if (hour >= 5 && hour <= 10) g.t_morning = 1;
  if (hour >= 17 && hour <= 21) g.t_evening = 1;
  if (hour >= 22 || hour < 5) g.t_night = 1;
  return g;
}

export function deriveSignals({ sp, sound, motion, chips = [], context = '', hour = 12 }) {
  const c = contextSignals(context);
  const g = { ...soundSignals(sp, sound), ...motionSignals(motion), ...timeSignals(hour), ...c.g };
  for (const id of chips) g[id] = 1;
  return { g, hits: c.hits };
}

// ---- health ----------------------------------------------------------------------
export function healthCheck(sp, context, g, topMood, topP, recentPain = 0) {
  const t = (context || '').toLowerCase();
  let level = 'none';
  const reasons = [];
  if (HEALTH.urgent[sp].test(t)) {
    level = 'urgent';
    reasons.push('your note mentions something that can be an emergency');
  } else if (HEALTH.watch.test(t) || g.s_yelp || (topMood === 'pain' && topP > 0.4)) {
    level = 'watch';
    if (HEALTH.watch.test(t)) reasons.push('your note mentions a possible health sign');
    if (g.s_yelp) reasons.push('there was a sharp, high-pitched cry');
  }
  if (level === 'none' && recentPain >= 3) {
    level = 'watch';
    reasons.push('similar distress readings have come up several times this week');
  }
  return { level, reasons };
}

// ---- scoring ---------------------------------------------------------------------
function priorFor(pet, sp, mood) {
  const ans = (pet.profile && pet.profile.answers) || [];
  let s = 0;
  SPECIES[sp].questions.forEach((q, i) => {
    const a = ans[i];
    if (a != null && q.opts[a] && q.opts[a].prior[mood]) s += q.opts[a].prior[mood];
  });
  return s;
}

export function scoreMoods({ sp, g, pet, cards = [], emb }) {
  const moods = SPECIES[sp].moods;
  const model = pet.model || { bias: {}, assoc: {}, samples: [] };
  const scores = {};
  const contrib = {};
  for (const [id, m] of Object.entries(moods)) {
    let sc = 0;
    const c = [];
    for (const [sig, w] of Object.entries(m.w)) {
      if (g[sig]) {
        sc += w * g[sig];
        c.push({ sig, w });
      }
    }
    const b = (model.bias && model.bias[id]) || 0;
    if (b) sc += b;
    const pr = priorFor(pet, sp, id);
    if (pr) sc += pr;
    for (const sig of Object.keys(g)) {
      if (sig.startsWith('c_')) {
        const a = model.assoc && model.assoc[sig] && model.assoc[sig][id];
        if (a) {
          sc += 0.8 * a;
          c.push({ sig: sig + ':learned', w: 0.8 * a });
        }
      }
    }
    scores[id] = sc;
    contrib[id] = c;
  }
  let cardMatch = null;
  let memVotes = [];
  if (emb) {
    for (const card of cards) {
      const s = similarity(emb, card.embedding);
      if (s >= MATCH && (!cardMatch || s > cardMatch.sim)) cardMatch = { card, sim: s };
    }
    if (cardMatch && cardMatch.card.mood && scores[cardMatch.card.mood] !== undefined) {
      const add = 3 * cardMatch.sim;
      scores[cardMatch.card.mood] += add;
      contrib[cardMatch.card.mood].push({ sig: 'card', w: add });
    }
    memVotes = (model.samples || [])
      .map((s) => ({ mood: s.mood, sim: similarity(emb, s.emb) }))
      .filter((x) => x.sim >= MEM && scores[x.mood] !== undefined)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 5);
    for (const v of memVotes) {
      const add = 1.2 * ((v.sim - MEM) / (1 - MEM)) + 0.3;
      scores[v.mood] += add;
      contrib[v.mood].push({ sig: 'memory', w: add });
    }
  }
  const T = 1.3;
  const ids = Object.keys(scores);
  const mx = Math.max(...ids.map((i) => scores[i]));
  const ex = ids.map((i) => Math.exp((scores[i] - mx) / T));
  const z = ex.reduce((a, b) => a + b, 0);
  const ranked = ids.map((id, i) => ({ id, score: scores[id], p: ex[i] / z })).sort((a, b) => b.p - a.p);
  return { ranked, contrib, cardMatch, memVotes };
}

// ---- evidence --------------------------------------------------------------------
const pitchWord = (sp, hz) => {
  const { hi, lo } = SPECIES[sp].pitch;
  return hz >= hi ? 'high' : hz <= lo ? 'low' : 'mid';
};

export function buildEvidence({ sp, sound, motion, chips, context, g, hits, top, contrib, cardMatch, memVotes }) {
  const ev = [];
  if (sound) {
    if (sound.count === 0) {
      ev.push({ k: 'Sound', t: `No clear vocal sounds in ${sound.duration} s${g.s_purr ? ', but a purr was detected' : ''}`, tag: 'auto' });
    } else {
      const parts = [`${sound.count} ${g.s_short ? 'short, sharp ' : g.s_long ? 'long ' : ''}sound${sound.count > 1 ? 's' : ''} in ${sound.duration} s`];
      if (sound.pitch) parts.push(`${pitchWord(sp, sound.pitch)} pitch`);
      if (g.s_rapid) parts.push('fired off quickly');
      if (g.s_purr) parts.push('with purring');
      ev.push({ k: 'Sound', t: parts.join(', '), tag: 'auto' });
    }
  }
  if (motion) {
    const lvl = motion.activity > 0.55 ? 'High' : motion.activity > 0.2 ? 'Moderate' : 'Low';
    ev.push({ k: 'Motion', t: `${lvl} activity${g.m_pace ? ', pacing back and forth' : ''}${g.m_jump ? ', with jumps' : ''}`, tag: 'auto' });
  }
  if (chips && chips.length) ev.push({ k: 'Body', t: chips.map((c) => chipLabel(sp, c)).join(', '), tag: 'you' });
  if (context && context.trim()) {
    const c = context.trim();
    ev.push({ k: 'Your note', t: `"${c.length > 70 ? c.slice(0, 67) + '...' : c}"`, tag: 'you' });
  }
  if (g.t_evening || g.t_night || g.t_morning) {
    const when = g.t_evening ? 'evening' : g.t_night ? 'night' : 'morning';
    const used = (contrib[top] || []).some((c) => c.sig.startsWith('t_'));
    if (used) ev.push({ k: 'Time', t: `It was ${when}, which fits this mood`, tag: '' });
  }
  if (cardMatch) ev.push({ k: 'Memory', t: `Matches "${cardMatch.card.label}" from your ${SPECIES[sp].sound.dict.toLowerCase()} (${cardMatch.card.n} saved)`, tag: '' });
  const own = memVotes.filter((v) => v.mood === top);
  if (own.length) ev.push({ k: 'Memory', t: `Sounds like ${own.length} past clip${own.length > 1 ? 's' : ''} you confirmed as this`, tag: '' });
  const learned = (contrib[top] || []).filter((c) => c.sig.endsWith(':learned'));
  if (learned.length) {
    const sig = learned[0].sig.replace(':learned', '');
    const hit = hits.find((h) => h.sig === sig);
    if (hit) ev.push({ k: 'Memory', t: `You have told me before that ${hit.label} often means this`, tag: '' });
  }
  return ev;
}

// ---- main entry ------------------------------------------------------------------
export function interpret({ sp, sound, motion, chips = [], context = '', hour = 12 }, pet, cards = [], recentPain = 0) {
  const { g, hits } = deriveSignals({ sp, sound, motion, chips, context, hour });
  const emb = sound && sound.emb;
  const sc = scoreMoods({ sp, g, pet, cards, emb });
  const top = sc.ranked[0];
  const positive = (sc.contrib[top.id] || []).reduce((a, c) => a + Math.max(0, c.w), 0);
  const low = positive < 2;
  let conf = Math.round(clamp(top.p * 100, 5, 92));
  if (low) conf = Math.min(conf, 35);
  const evidence = buildEvidence({ sp, sound, motion, chips, context, g, hits, top: top.id, contrib: sc.contrib, cardMatch: sc.cardMatch, memVotes: sc.memVotes });
  const health = healthCheck(sp, context, g, top.id, top.p, recentPain);
  return {
    mood: top.id,
    conf,
    low,
    alts: sc.ranked.slice(1, 3).filter((r) => r.p > 0.12).map((r) => ({ mood: r.id, p: Math.round(r.p * 100) })),
    evidence,
    health,
    signals: g,
    cardId: sc.cardMatch ? sc.cardMatch.card.id : null,
  };
}

// ---- learning --------------------------------------------------------------------
export function learn(pet, reading, verdict, correctMood) {
  const m = pet.model || (pet.model = { bias: {}, assoc: {}, samples: [] });
  m.bias = m.bias || {};
  m.assoc = m.assoc || {};
  m.samples = m.samples || [];
  const top = reading.result.mood;
  const ctxSigs = Object.keys(reading.result.signals || {}).filter((k) => k.startsWith('c_'));
  const add = (o, k, v, lim) => (o[k] = clamp((o[k] || 0) + v, -lim, lim));
  const remember = (mood) => {
    if (reading.sound && reading.sound.emb) {
      m.samples.push({ emb: reading.sound.emb, mood });
      if (m.samples.length > 60) m.samples.shift();
    }
  };
  const assoc = (mood, v) =>
    ctxSigs.forEach((s) => {
      m.assoc[s] = m.assoc[s] || {};
      add(m.assoc[s], mood, v, 3);
    });
  if (verdict === 'spot') {
    add(m.bias, top, 0.3, 3);
    assoc(top, 1);
    remember(top);
  } else if (verdict === 'close') {
    add(m.bias, top, 0.1, 3);
  } else if (verdict === 'wrong' && correctMood) {
    add(m.bias, top, -0.4, 3);
    add(m.bias, correctMood, 0.5, 3);
    assoc(correctMood, 1.5);
    remember(correctMood);
  }
  reading.feedback = { verdict, mood: verdict === 'wrong' ? correctMood : top, ts: Date.now() };
  return pet;
}

// Fold a new fingerprint into a named card (running mean).
export function mergeEmbedding(card, emb) {
  const n = card.n || 1;
  card.embedding = {
    b: card.embedding.b.map((v, i) => (v * n + emb.b[i]) / (n + 1)),
    lp: (card.embedding.lp * n + emb.lp) / (n + 1),
    ld: (card.embedding.ld * n + emb.ld) / (n + 1),
  };
  card.n = n + 1;
  return card;
}
