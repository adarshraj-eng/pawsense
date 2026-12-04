// On-device motion analysis from video using simple frame differencing.
// Gives activity level, pacing (left-right reversals) and jumps (vertical bursts).

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r2 = (v) => Math.round(v * 100) / 100;
export const W = 64;
export const H = 48;

// prev/cur are grayscale Uint8 arrays of W*H. Returns the moving fraction and its centroid.
export function frameDiff(prev, cur, thr = 18) {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (Math.abs(cur[i] - prev[i]) > thr) {
        n++;
        sx += x;
        sy += y;
      }
    }
  }
  const f = n / (W * H);
  return { f, cx: n ? sx / n / W : null, cy: n ? sy / n / H : null };
}

export function summarizeMotion(samples) {
  if (!samples || samples.length < 3) return null;
  const mean = samples.reduce((a, s) => a + s.f, 0) / samples.length;
  const activity = clamp(mean / 0.12, 0, 1);

  let rev = 0;
  let lastDir = 0;
  let lastX = null;
  for (const s of samples) {
    if (s.cx == null || s.f <= 0.02) continue;
    if (lastX == null) {
      lastX = s.cx;
      continue;
    }
    const d = s.cx - lastX;
    if (Math.abs(d) > 0.04) {
      const dir = Math.sign(d);
      if (lastDir && dir !== lastDir) rev++;
      lastDir = dir;
      lastX = s.cx;
    }
  }
  const pacing = clamp(rev / 6, 0, 1);

  let jumps = 0;
  const ys = samples.map((s) => s.cy);
  for (let i = 0; i + 4 < ys.length; i++) {
    if (ys[i] == null) continue;
    let min = ys[i];
    let minAt = i;
    for (let j = i + 1; j <= i + 4; j++) {
      if (ys[j] != null && ys[j] < min) {
        min = ys[j];
        minAt = j;
      }
    }
    if (ys[i] - min > 0.1 && minAt > i) {
      const after = ys[Math.min(ys.length - 1, minAt + 2)];
      if (after != null && after - min > 0.08) {
        jumps++;
        i = minAt + 2;
      }
    }
  }
  const jump = clamp(jumps / 2, 0, 1);
  return { activity: r2(activity), pacing: r2(pacing), jump: r2(jump), n: samples.length };
}

function grayFrame(ctx) {
  const d = ctx.getImageData(0, 0, W, H).data;
  const g = new Uint8Array(W * H);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
  return g;
}

// Live sampling from a <video> element while recording.
export class MotionSampler {
  constructor(video) {
    this.video = video;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.prev = null;
    this.samples = [];
    this.timer = null;
    this.snaps = []; // a few larger frames for the person/pet check
    this.snapTimer = null;
  }
  snap() {
    try {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 240;
      c.getContext('2d').drawImage(this.video, 0, 0, 320, 240);
      if (this.snaps.length < 8) this.snaps.push(c);
    } catch (e) {
      /* video not ready yet */
    }
  }
  start(fps = 6) {
    setTimeout(() => this.snap(), 400);
    this.snapTimer = setInterval(() => this.snap(), 1500);
    this.timer = setInterval(() => {
      try {
        this.ctx.drawImage(this.video, 0, 0, W, H);
        const cur = grayFrame(this.ctx);
        if (this.prev) this.samples.push(frameDiff(this.prev, cur));
        this.prev = cur;
      } catch (e) {
        /* video not ready yet */
      }
    }, 1000 / fps);
  }
  stop() {
    clearInterval(this.timer);
    clearInterval(this.snapTimer);
    return summarizeMotion(this.samples);
  }
}

// A few evenly spaced frames from an uploaded video, for the person/pet check.
export async function snapsFromVideoFile(file, n = 6) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = url;
  const out = [];
  try {
    await once(v, 'loadedmetadata', 4000);
    if (!isFinite(v.duration)) {
      v.currentTime = 1e6;
      await once(v, 'timeupdate', 1500);
    }
    const dur = Math.min(isFinite(v.duration) ? v.duration : 15, 15);
    if (!(dur > 0.3)) return out;
    for (let i = 0; i < n; i++) {
      v.currentTime = (dur * (i + 0.5)) / n;
      await once(v, 'seeked', 800);
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 240;
      c.getContext('2d').drawImage(v, 0, 0, 320, 240);
      out.push(c);
    }
  } catch (e) {
    /* return what we have */
  } finally {
    URL.revokeObjectURL(url);
  }
  return out;
}

const once = (el, ev, ms) =>
  new Promise((res) => {
    const t = setTimeout(res, ms);
    el.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true });
  });

// Analyse an uploaded video file by stepping through it. Returns null if the browser cannot decode it.
export async function analyzeVideoFile(file, { maxSec = 15, step = 0.17 } = {}) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = url;
  try {
    await once(v, 'loadedmetadata', 4000);
    if (!isFinite(v.duration)) {
      v.currentTime = 1e6;
      await once(v, 'timeupdate', 1500);
      v.currentTime = 0;
      await once(v, 'seeked', 1000);
    }
    const dur = Math.min(isFinite(v.duration) ? v.duration : maxSec, maxSec);
    if (!(dur > 0.5)) return null;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let prev = null;
    const samples = [];
    for (let t = 0; t < dur; t += step) {
      v.currentTime = t;
      await once(v, 'seeked', 800);
      ctx.drawImage(v, 0, 0, W, H);
      const cur = grayFrame(ctx);
      if (prev) samples.push(frameDiff(prev, cur));
      prev = cur;
    }
    return summarizeMotion(samples);
  } catch (e) {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
