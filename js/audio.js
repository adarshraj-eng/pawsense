// On-device sound analysis. Pure DSP (no DOM at import time, so it can be unit tested in Node).
// Finds vocal events, estimates pitch and timbre, detects purring, and builds a compact
// "sound fingerprint" used by the personal bark/meow dictionary.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const vr = re[b] * cr - im[b] * ci;
        const vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr;
        im[b] = im[a] - vi;
        re[a] += vr;
        im[a] += vi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

export function rmsEnvelope(x, sr, hopSec = 0.01, winSec = 0.02) {
  const hop = Math.max(1, Math.round(sr * hopSec));
  const win = Math.max(hop, Math.round(sr * winSec));
  const n = Math.max(0, Math.floor((x.length - win) / hop) + 1);
  const env = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    const o = f * hop;
    for (let i = 0; i < win; i++) s += x[o + i] * x[o + i];
    env[f] = Math.sqrt(s / win);
  }
  return env;
}

export function findEvents(env, hopSec = 0.01) {
  if (!env.length) return [];
  const sorted = Float32Array.from(env).sort();
  const floor = sorted[Math.floor(sorted.length * 0.2)];
  const peak = sorted[sorted.length - 1];
  if (peak < 0.004) return [];
  const thr = Math.max(floor * 3, peak * 0.2, 0.008);
  const raw = [];
  let start = -1;
  for (let i = 0; i < env.length; i++) {
    if (env[i] >= thr) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      raw.push([start, i - 1]);
      start = -1;
    }
  }
  if (start >= 0) raw.push([start, env.length - 1]);
  const gap = Math.round(0.08 / hopSec);
  const merged = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && r[0] - last[1] <= gap) last[1] = r[1];
    else merged.push([...r]);
  }
  const minLen = Math.round(0.06 / hopSec);
  return merged
    .filter((r) => r[1] - r[0] + 1 >= minLen)
    .slice(0, 50)
    .map(([a, b]) => {
      let pk = a;
      for (let i = a; i <= b; i++) if (env[i] > env[pk]) pk = i;
      return { start: a, end: b, peakIdx: pk, peak: env[pk] };
    });
}

// Normalised autocorrelation pitch estimate on a short window.
export function pitchAC(x, sr, center, winSec = 0.04) {
  const len = Math.round(sr * winSec);
  let s = Math.max(0, center - (len >> 1));
  const e = Math.min(x.length, s + len);
  s = Math.max(0, e - len);
  const w = x.subarray(s, e);
  if (w.length < len / 2) return { f0: 0, clarity: 0 };
  let dc = 0;
  for (let i = 0; i < w.length; i++) dc += w[i];
  dc /= w.length;
  const y = new Float32Array(w.length);
  let r0 = 0;
  for (let i = 0; i < w.length; i++) {
    y[i] = w[i] - dc;
    r0 += y[i] * y[i];
  }
  if (r0 < 1e-9) return { f0: 0, clarity: 0 };
  const minLag = Math.floor(sr / 1500);
  const maxLag = Math.min(Math.floor(sr / 60), w.length - 2);
  let best = 0;
  let bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let r = 0;
    for (let i = 0; i + lag < y.length; i++) r += y[i] * y[i + lag];
    r /= r0;
    if (r > best) {
      best = r;
      bestLag = lag;
    }
  }
  return bestLag ? { f0: sr / bestLag, clarity: clamp(best, 0, 1) } : { f0: 0, clarity: 0 };
}

const NB = 12;
// 12 log-spaced bands between 100 Hz and ~8 kHz: a rough timbre fingerprint.
export function bandsAt(x, sr, center, size = 1024) {
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const s = clamp(center - (size >> 1), 0, Math.max(0, x.length - size));
  for (let i = 0; i < size; i++) {
    const v = x[s + i] || 0;
    re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)));
  }
  fft(re, im);
  const nyq = sr / 2;
  const hi = Math.min(8000, nyq * 0.95);
  const lo = 100;
  const edges = [];
  for (let b = 0; b <= NB; b++) edges.push(lo * Math.pow(hi / lo, b / NB));
  const binHz = sr / size;
  const out = new Array(NB).fill(0);
  let num = 0;
  let den = 0;
  for (let k = 1; k < size / 2; k++) {
    const f = k * binHz;
    const p = re[k] * re[k] + im[k] * im[k];
    if (f >= lo && f < hi) {
      num += f * p;
      den += p;
      for (let b = 0; b < NB; b++) {
        if (f >= edges[b] && f < edges[b + 1]) {
          out[b] += p;
          break;
        }
      }
    }
  }
  return { bands: out.map((v) => Math.log10(v + 1e-9)), centroid: den ? num / den : 0 };
}

// Purring: a steady 20-30 Hz amplitude pulse riding on low-frequency energy.
export function purrScore(x, sr) {
  if (x.length < sr * 0.8) return 0;
  const hopSec = 0.005;
  const env = rmsEnvelope(x, sr, hopSec, 0.01);
  if (env.length < 60) return 0;
  const m = mean(Array.from(env));
  const d = Array.from(env, (v) => v - m);
  let r0 = 0;
  for (const v of d) r0 += v * v;
  if (r0 < 1e-12) return 0;
  let ac = 0;
  for (let lag = 6; lag <= 11; lag++) {
    let r = 0;
    for (let i = 0; i + lag < d.length; i++) r += d[i] * d[i + lag];
    ac = Math.max(ac, r / r0);
  }
  const size = 8192;
  const ratios = [];
  for (let s = 0; s + size <= x.length && ratios.length < 6; s += size * 2) {
    const re = Float32Array.from(x.subarray(s, s + size));
    const im = new Float32Array(size);
    fft(re, im);
    let low = 0;
    let all = 0;
    const binHz = sr / size;
    for (let k = 1; k < size / 2; k++) {
      const f = k * binHz;
      const p = re[k] * re[k] + im[k] * im[k];
      if (f >= 20 && f <= 8000) all += p;
      if (f >= 20 && f <= 220) low += p;
    }
    ratios.push(all ? low / all : 0);
  }
  const lowRatio = mean(ratios);
  return clamp(ac, 0, 1) * clamp(lowRatio * 2, 0, 1);
}

export function analyzeSamples(x, sr) {
  const hop = 0.01;
  const duration = x.length / sr;
  const env = rmsEnvelope(x, sr, hop, 0.02);
  let peak = 0;
  for (const v of env) if (v > peak) peak = v;
  const found = findEvents(env, hop);
  const events = found.map((e) => {
    const center = Math.round(e.peakIdx * hop * sr + 0.01 * sr);
    const p = pitchAC(x, sr, center);
    const b = bandsAt(x, sr, center);
    return { t: e.start * hop, dur: (e.end - e.start + 1) * hop, peak: e.peak, f0: p.f0, clarity: p.clarity, bands: b.bands, centroid: b.centroid };
  });
  const count = events.length;
  const clear = events.filter((e) => e.clarity > 0.3 && e.f0 > 0);
  const pitch = clear.length ? median(clear.map((e) => e.f0)) : null;
  let rate = 0;
  if (count >= 2) {
    const span = events[count - 1].t - events[0].t;
    rate = span > 0 ? (count - 1) / span : 0;
  }
  let emb = null;
  if (count) {
    const acc = new Array(NB).fill(0);
    for (const e of events) {
      const m = mean(e.bands);
      e.bands.forEach((v, i) => (acc[i] += (v - m) / count));
    }
    emb = { b: acc, lp: Math.log(pitch || 300), ld: Math.log(mean(events.map((e) => e.dur)) + 0.01) };
  }
  return {
    duration: Math.round(duration * 10) / 10,
    count,
    rate: Math.round(rate * 100) / 100,
    meanDur: count ? Math.round(mean(events.map((e) => e.dur)) * 100) / 100 : 0,
    pitch: pitch ? Math.round(pitch) : null,
    clarity: count ? Math.round(mean(events.map((e) => e.clarity)) * 100) / 100 : 0,
    peak: Math.round(peak * 1000) / 1000,
    centroid: count ? Math.round(mean(events.map((e) => e.centroid))) : 0,
    purr: Math.round(purrScore(x, sr) * 100) / 100,
    emb,
    events,
  };
}

// Browser only: turn a recorded or uploaded blob into mono samples.
export async function decodeBlob(blob, maxSec = 20) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  try {
    const ab = await blob.arrayBuffer();
    const buf = await new Promise((res, rej) => {
      const p = ctx.decodeAudioData(ab, res, rej);
      if (p && p.catch) p.catch(rej);
    });
    const n = Math.min(buf.length, Math.floor(maxSec * buf.sampleRate));
    const out = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels;
    }
    return { samples: out, sr: buf.sampleRate };
  } finally {
    if (ctx.close) ctx.close();
  }
}
