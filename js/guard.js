// Pawsense guard: is this clip a pet, or a person (maybe doing a pet voice)?
// Sound is checked with YAMNet, video frames with COCO-SSD. Both run on this device and are
// stored in /models, so nothing is sent anywhere. The decision rules are plain functions so they
// can be tested in Node; the model loading and inference below them need a browser.

// YAMNet class numbers (from its class map) that mean a human voice or body sound.
export const HUMAN_CLASSES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26, 27, 35, 39, 42, 44];
// Dog, bark, yip, howl, bow-wow, growl, dog whimper, cat, purr, meow, hiss, caterwaul, canids.
export const ANIMAL_CLASSES = [69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 117];

const HUMAN_WORDS = {
  0: 'speech', 1: 'a child talking', 2: 'conversation', 3: 'talking', 4: 'babbling', 5: 'speech', 6: 'shouting', 7: 'shouting',
  8: 'whooping', 9: 'yelling', 10: 'shouting', 11: 'screaming', 12: 'whispering', 13: 'laughing', 14: 'laughing', 15: 'giggling',
  16: 'laughing', 17: 'laughing', 18: 'laughing', 19: 'crying', 20: 'crying', 22: 'moaning', 23: 'a sigh', 24: 'singing',
  25: 'singing', 26: 'singing', 27: 'chanting', 35: 'whistling', 39: 'a gasp', 42: 'a cough', 44: 'a sneeze',
};
const ANIMAL_WORDS = { 69: 'a dog', 70: 'a dog barking', 71: 'a dog', 72: 'a dog howling', 73: 'a dog barking', 74: 'a dog growling', 75: 'a dog whimpering', 117: 'a dog', 76: 'a cat', 77: 'a cat purring', 78: 'a cat meowing', 79: 'a cat hissing', 80: 'a cat' };

// ---- rules (pure) -------------------------------------------------------------------------

// scoreFrames: one array of 521 class scores per YAMNet frame (about every half second).
export function summarizeScores(scoreFrames) {
  let human = 0, animal = 0, humanClass = 0, animalClass = 69, humanFrames = 0, animalFrames = 0;
  for (const f of scoreFrames) {
    let h = 0, hc = 0, a = 0, ac = 69;
    for (const i of HUMAN_CLASSES) if (f[i] > h) { h = f[i]; hc = i; }
    for (const i of ANIMAL_CLASSES) if (f[i] > a) { a = f[i]; ac = i; }
    if (h > human) { human = h; humanClass = hc; }
    if (a > animal) { animal = a; animalClass = ac; }
    if (h >= 0.3 && h > a) humanFrames++;
    else if (a >= 0.25 && a >= h) animalFrames++;
  }
  return { human, animal, humanClass, animalClass, humanFrames, animalFrames, frames: scoreFrames.length };
}

// Most of the clip sounds like a person => human. Mostly a dog or cat => pet. Otherwise unsure.
export function judgeAudio(s) {
  if (!s || !s.frames) return null;
  if (s.humanFrames > s.animalFrames) return { verdict: 'human', conf: s.human, what: HUMAN_WORDS[s.humanClass] || 'a person' };
  if (s.animalFrames > 0) return { verdict: 'pet', conf: s.animal, what: ANIMAL_WORDS[s.animalClass] || 'an animal' };
  return { verdict: 'unsure', conf: Math.max(s.human, s.animal), what: '' };
}

// dets: per sampled frame, the best score for each thing COCO-SSD looks for.
export function judgeVideo(dets) {
  const n = dets.length;
  if (!n) return null;
  const petFrames = dets.filter((d) => Math.max(d.dog, d.cat) >= 0.4).length;
  const personFrames = dets.filter((d) => d.person >= 0.5).length;
  if (petFrames > 0) {
    const cat = dets.reduce((m, d) => Math.max(m, d.cat), 0) > dets.reduce((m, d) => Math.max(m, d.dog), 0);
    return { verdict: 'pet', conf: Math.max(...dets.map((d) => Math.max(d.dog, d.cat))), what: cat ? 'a cat' : 'a dog' };
  }
  if (personFrames >= Math.ceil(n / 3)) return { verdict: 'human', conf: Math.max(...dets.map((d) => d.person)), what: 'a person' };
  return { verdict: 'unsure', conf: 0, what: '' };
}

// Peak and average loudness of the raw clip, before any boost.
export function levelOf(x) {
  let peak = 0, sum = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; sum += x[i] * x[i]; }
  return { peak, rms: x.length ? Math.sqrt(sum / x.length) : 0 };
}
export const isSilent = (lvl) => lvl.peak < 0.01 || lvl.rms < 0.0015;

// Put the sound and video checks together. A reading needs positive evidence of a pet:
// verdict 'pet' passes; 'human', 'silent', 'nopet' and 'error' all stop with a reason.
export function combine(audio, video) {
  const aHuman = audio && audio.verdict === 'human';
  const aPet = audio && audio.verdict === 'pet';
  const aSilent = audio && audio.verdict === 'silent';
  const vHuman = video && video.verdict === 'human';
  const out = (verdict, reason) => ({ verdict, reason, audio, video });
  if (video && video.verdict === 'pet') return out('pet', `I can see ${video.what}.`);
  if (aPet) {
    if (vHuman && audio.conf < 0.5) return out('human', 'I can see a person and no pet in the video.');
    return out('pet', `It sounds like ${audio.what}.`);
  }
  if (vHuman && aHuman) return out('human', `I can see a person and I mostly hear ${audio.what}.`);
  if (vHuman) return out('human', 'I can see a person and no pet in the video.');
  if (aHuman) return out('human', `I mostly hear ${audio.what}, not a pet.`);
  if (aSilent && !video) return out('silent', "I couldn't hear anything in that clip. Check the microphone isn't muted and record closer.");
  return out('nopet', "I couldn't hear or see a pet in that clip.");
}

// ---- browser: models --------------------------------------------------------------------------
const loaded = { tf: null, audio: null, video: null };
const loadScript = (src) =>
  new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
const once = (key, make) => {
  if (!loaded[key]) loaded[key] = make().catch((e) => { loaded[key] = null; throw e; });
  return loaded[key];
};
const getTf = () => once('tf', async () => {
  if (!window.tf) await loadScript('vendor/tf.min.js');
  await window.tf.ready();
  return window.tf;
});
const getAudioModel = () => once('audio', async () => (await getTf()).loadGraphModel('models/yamnet/model.json'));
const getVideoModel = () => once('video', async () => {
  await getTf();
  if (!window.cocoSsd) await loadScript('vendor/coco-ssd.min.js');
  return window.cocoSsd.load({ modelUrl: 'models/coco/model.json' });
});
export const modelsReady = () => !!(loaded.audio && loaded.video);

function to16k(x, sr) {
  if (sr === 16000) return x;
  const r = sr / 16000;
  const n = Math.floor(x.length / r);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * r);
    const b = Math.max(a + 1, Math.floor((i + 1) * r));
    let s = 0;
    for (let j = a; j < b && j < x.length; j++) s += x[j];
    out[i] = s / (b - a);
  }
  return out;
}

async function scoreAudio(samples, sr, maxSec = 10) {
  const tf = await getTf();
  const model = await getAudioModel();
  let w = to16k(samples, sr);
  if (w.length > 16000 * maxSec) w = w.slice(0, 16000 * maxSec);
  let peak = 0;
  for (let i = 0; i < w.length; i++) peak = Math.max(peak, Math.abs(w[i]));
  if (peak > 0.002 && peak < 0.5) { // lift quiet clips so they are comparable
    const g = Math.min(8, 0.9 / peak);
    w = w.map((v) => v * g);
  }
  if (w.length < 15600) { const p = new Float32Array(15600); p.set(w); w = p; }
  const out = model.predict(tf.tensor1d(w));
  const list = Array.isArray(out) ? out : [out];
  const scores = list.find((t) => t.shape[t.shape.length - 1] === 521);
  const arr = await scores.array();
  list.forEach((t) => t.dispose());
  return arr;
}

async function scoreFrames(frames) {
  const model = await getVideoModel();
  const dets = [];
  for (const c of frames) {
    const found = await model.detect(c, 10, 0.3);
    const best = (name) => found.filter((d) => d.class === name).reduce((m, d) => Math.max(m, d.score), 0);
    dets.push({ person: best('person'), dog: best('dog'), cat: best('cat') });
  }
  return dets;
}

// samples/sr: decoded sound (or null). frames: canvases from the video (or empty).
export async function checkClip({ samples, sr, frames = [], onStatus = () => {} }) {
  try {
    if (!modelsReady()) onStatus('download');
    let audio = null;
    let video = null;
    if (samples && samples.length) {
      if (isSilent(levelOf(samples))) audio = { verdict: 'silent', conf: 0, what: '' };
      else audio = judgeAudio(summarizeScores(await scoreAudio(samples, sr)));
    }
    if (frames.length) video = judgeVideo(await scoreFrames(frames));
    const r = combine(audio, video);
    return { verdict: r.verdict, reason: r.reason, audio, video };
  } catch (e) {
    console.warn('Pet check failed', e);
    return { verdict: 'error', reason: "I couldn't run the pet check on this device, so I can't tell if that was a pet.", error: true, audio: null, video: null };
  }
}
