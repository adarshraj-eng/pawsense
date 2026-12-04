// Pawsense: app shell. State, navigation, capture (camera and microphone), and event handling.
// Everything runs on this device. No accounts, no uploads.
import * as db from './db.js';
import { screen, sheetView, themeFor, activePet } from './views.js';
import { SPECIES } from './species.js';
import { interpret, learn, mergeEmbedding, similarity, MATCH } from './engine.js';
import { decodeBlob, analyzeSamples } from './audio.js';
import { MotionSampler, analyzeVideoFile, snapsFromVideoFile } from './motion.js';
import { checkClip } from './guard.js';
import { lineFor, resolvePersona, speak, stopSpeaking } from './voice.js';
import { buildBackup, validateBackup, applyBackup, backupFileName } from './backup.js';

const S = {
  pets: [], readings: [], cards: [], logs: [], settings: {}, activeId: null,
  route: { name: 'welcome' },
  ui: { dd: false, mode: 'video', ctx: '', chips: [], sheet: null, pendingImport: null, setup: { sp: 'dog', name: '', photo: null, answers: [null, null, null], err: '' } },
};
const $ = (s) => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MAX_SEC = 15;
let depth = 0;

// ---- rendering ------------------------------------------------------------------------
function render() {
  const th = themeFor(S);
  const st = document.documentElement.style;
  st.setProperty('--S', th.S); st.setProperty('--S2', th.S2); st.setProperty('--SL', th.SL);
  st.setProperty('--dk', th.dk); st.setProperty('--rd', th.rd);
  th.cc.forEach((c, i) => st.setProperty('--cc' + i, c));
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = th.S;
  $('#app').innerHTML = screen(S);
  $('#sheet-root').innerHTML = sheetView(S);
  if (S.route.name === 'capture') initCapture();
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}

// mode: 'push' adds a history entry, 'replace' swaps the current one, 'none' only changes the screen
function go(name, params = {}, mode = 'push') {
  stopCapture();
  stopSpeaking();
  S.route = { name, ...params };
  S.ui.dd = false;
  S.ui.sheet = null;
  if (mode === 'push') { history.pushState(S.route, ''); depth++; }
  else if (mode === 'replace') history.replaceState(S.route, '');
  window.scrollTo(0, 0);
  render();
}

window.addEventListener('popstate', (e) => {
  depth = Math.max(0, depth - 1);
  stopCapture();
  const st = e.state;
  S.route = st && st.name && st.name !== 'analyzing' && st.name !== 'notpet' ? st : { name: S.pets.length ? 'home' : 'welcome' };
  S.ui.sheet = null;
  S.ui.dd = false;
  render();
});

const setActive = (id) => {
  S.activeId = id;
  S.settings.activeId = id;
  db.saveSettings(S.settings);
};
const lastMood = (pet) => {
  const r = S.readings.filter((x) => x.petId === pet.id).sort((a, b) => b.ts - a.ts)[0];
  return r ? r.result.mood : pet.sp === 'dog' ? 'anticipation' : 'food';
};

// ---- photos ------------------------------------------------------------------------------
async function resizeImage(file, size) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const s = Math.min(img.width, img.height);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}
function pickPhoto(cb) {
  const inp = $('#photo');
  inp.value = '';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    try { cb(await resizeImage(f, 320)); } catch (e) { toast("Couldn't read that image."); }
  };
  inp.click();
}

// ---- capture -------------------------------------------------------------------------------
const media = { stream: null, rec: null, chunks: [], timer: null, t0: 0, motion: null, actx: null, raf: 0, discard: false, token: 0, mime: '' };

function pickMime(video) {
  const list = video
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return (window.MediaRecorder && list.find((m) => MediaRecorder.isTypeSupported(m))) || '';
}
function setStat(text, live = false) {
  const s = $('#stat'); const t = $('#stattxt');
  if (t) t.textContent = text;
  if (s) s.classList.toggle('live', live);
}
function mediaError(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Camera or microphone access is blocked. Allow it in your browser settings, or choose a file instead.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No camera or microphone was found. You can choose a file instead.';
  if (n === 'NotReadableError') return 'Another app is using the camera or microphone.';
  if (n === 'NoSupport') return 'Recording is not supported in this browser. Choose a file instead.';
  return "Couldn't start the camera or microphone. You can choose a file instead.";
}

async function initCapture() {
  const token = ++media.token;
  const video = S.ui.mode === 'video';
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) throw Object.assign(new Error('x'), { name: 'NoSupport' });
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: video ? { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } } : false,
    });
    if (token !== media.token || S.route.name !== 'capture') { stream.getTracks().forEach((t) => t.stop()); return; }
    media.stream = stream;
    if (video) {
      const v = $('#live');
      v.srcObject = stream;
      v.play().catch(() => {});
    } else startLevel(stream);
    setStat('Ready');
    const msg = $('#capmsg');
    if (msg && video) msg.textContent = '';
  } catch (e) {
    if (token !== media.token) return;
    setStat('Unavailable');
    const msg = $('#capmsg');
    if (msg) msg.textContent = mediaError(e);
  }
}

function startLevel(stream) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    media.actx = new Ctx();
    const src = media.actx.createMediaStreamSource(stream);
    const an = media.actx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    const loop = () => {
      an.getByteTimeDomainData(buf);
      let s = 0;
      for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
      const rms = Math.sqrt(s / buf.length);
      const el = $('#liveRing svg');
      if (el) el.style.transform = `scale(${1 + Math.min(0.25, rms * 1.4)})`;
      media.raf = requestAnimationFrame(loop);
    };
    loop();
  } catch (e) { /* the level ring is only decoration */ }
}

function stopCapture() {
  media.token++;
  clearInterval(media.timer);
  cancelAnimationFrame(media.raf);
  if (media.rec && media.rec.state !== 'inactive') { media.discard = true; try { media.rec.stop(); } catch (e) { /* already stopped */ } }
  if (media.motion) { media.motion.stop(); media.motion = null; }
  if (media.stream) media.stream.getTracks().forEach((t) => t.stop());
  if (media.actx && media.actx.close) media.actx.close().catch(() => {});
  media.stream = null; media.rec = null; media.actx = null;
}

const fmt = (ms) => { const s = Math.floor(ms / 1000); return `0:${String(s).padStart(2, '0')}`; };

function toggleRecording() {
  const btn = $('#recbtn');
  if (media.rec && media.rec.state === 'recording') {
    if (Date.now() - media.t0 < 1500) { toast('Keep going for a moment, then stop.'); return; }
    media.rec.stop();
    return;
  }
  if (!media.stream) { toast('The camera or microphone is not ready yet.'); return; }
  const video = S.ui.mode === 'video';
  media.chunks = []; media.discard = false;
  media.mime = pickMime(video);
  try { media.rec = new MediaRecorder(media.stream, media.mime ? { mimeType: media.mime } : undefined); }
  catch (e) { toast('Recording is not supported here. Choose a file instead.'); return; }
  media.rec.ondataavailable = (e) => { if (e.data && e.data.size) media.chunks.push(e.data); };
  media.rec.onstop = onRecordStop;
  media.rec.start(250);
  media.t0 = Date.now();
  if (video) { media.motion = new MotionSampler($('#live')); media.motion.start(6); }
  btn.classList.add('on');
  btn.setAttribute('aria-label', 'Stop recording');
  setStat('Recording', true);
  media.timer = setInterval(() => {
    const el = Date.now() - media.t0;
    const t = $('#timer');
    if (t) t.textContent = `${fmt(el)} / ${fmt(MAX_SEC * 1000)}`;
    if (el >= MAX_SEC * 1000 && media.rec.state === 'recording') media.rec.stop();
  }, 200);
}

function onRecordStop() {
  clearInterval(media.timer);
  if (media.discard) return;
  const video = S.ui.mode === 'video';
  const blob = new Blob(media.chunks, { type: (media.rec && media.rec.mimeType) || media.mime || (video ? 'video/webm' : 'audio/webm') });
  const snaps = media.motion ? media.motion.snaps : [];
  const motion = media.motion ? media.motion.stop() : null;
  media.motion = null;
  stopCapture();
  processClip({ blob, kind: video ? 'video' : 'audio', motion, snaps });
}

// ---- analysis ------------------------------------------------------------------------------
// skipCheck is set when the owner says "it really is my pet" after the person/pet check said no.
async function processClip(clip, { skipCheck = false } = {}) {
  const { blob, kind, file = null, snaps = [] } = clip;
  let motion = clip.motion || null;
  const pet = activePet(S);
  if (!pet) return;
  const context = S.ui.ctx.trim();
  const chips = [...S.ui.chips];
  go('analyzing', {}, 'replace');
  let sound = null;
  let decoded = null;
  try {
    decoded = await decodeBlob(blob);
    const { events, ...rest } = analyzeSamples(decoded.samples, decoded.sr);
    sound = rest;
  } catch (e) { console.warn('Audio could not be decoded', e); }
  if (kind === 'video' && !motion && file) motion = await analyzeVideoFile(file);
  if (!sound && !motion) {
    toast("Couldn't read that clip. Try again or choose a different file.");
    go('home', {}, 'replace');
    return;
  }
  // Is this a pet at all? People testing the app on themselves, or doing a pet voice, stop here.
  let check = { verdict: 'unsure', reason: '', skipped: true };
  if (skipCheck) check = { ...(clip.check || {}), verdict: 'unsure', override: true };
  else {
    const frames = kind === 'video' ? (snaps.length ? snaps : file ? await snapsFromVideoFile(file) : []) : [];
    const note = $('#chknote');
    check = await checkClip({
      samples: decoded && decoded.samples, sr: decoded && decoded.sr, frames,
      onStatus: (s) => { if (s === 'download' && note) note.textContent = 'First time only: loading the small on-device models that tell pets from people (about 20 MB).'; },
    });
    if (check.verdict === 'human') {
      S.pending = { clip: { ...clip, motion, snaps: [], check }, check };
      go('notpet', {}, 'replace');
      return;
    }
  }
  const hour = new Date().getHours();
  const recentPain = S.readings.filter((r) => r.petId === pet.id && Date.now() - r.ts < 7 * 864e5 && r.result.mood === 'pain').length;
  const result = interpret({ sp: pet.sp, sound, motion, chips, context, hour }, pet, S.cards.filter((c) => c.petId === pet.id), recentPain);
  const slim = (v) => (v ? { verdict: v.verdict, conf: Math.round(v.conf * 100) / 100, what: v.what } : null);
  const reading = {
    id: uid(), petId: pet.id, ts: Date.now(), kind, sound, motion, chips, context, hour, result, feedback: null,
    check: { verdict: check.verdict, override: !!check.override, audio: slim(check.audio), video: slim(check.video) },
  };
  S.readings.unshift(reading);
  await db.put('readings', reading);
  S.ui.ctx = '';
  S.ui.chips = [];
  go('reading', { id: reading.id }, 'replace');
}

function reinterpret(r) {
  const pet = S.pets.find((p) => p.id === r.petId);
  const result = interpret({ sp: pet.sp, sound: r.sound, motion: r.motion, chips: r.chips, context: r.context, hour: r.hour }, pet, S.cards.filter((c) => c.petId === pet.id), 0);
  r.result = result;
  r.feedback = null;
  return db.put('readings', r);
}

// ---- helpers for actions -------------------------------------------------------------------
const readingOf = (id) => S.readings.find((r) => r.id === id);
const petOf = (r) => S.pets.find((p) => p.id === r.petId);
function lineOfReading(r) {
  const pet = petOf(r);
  const health = r.result.health || { level: 'none' };
  const pid = resolvePersona(pet.voice, pet.sp, r.result.mood, health);
  return { pid, text: lineFor({ persona: pid, sp: pet.sp, moodId: r.result.mood, name: pet.name, now: new Date(r.ts), low: r.result.low }) };
}
function download(obj, name) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const sheetText = () => ($('#sh-text') ? $('#sh-text').value.trim() : '');
const openSheet = (sh) => { S.ui.sheet = sh; render(); };
async function saveAllSettings() { await db.saveSettings(S.settings); }

// ---- actions (data-a) ----------------------------------------------------------------------
const ACT = {
  start: () => go('setup'),
  'notpet-retry': () => { S.pending = null; go('home', {}, 'replace'); },
  'notpet-override': () => { const p = S.pending; S.pending = null; if (p) processClip(p.clip, { skipCheck: true }); },
  back: () => (depth > 0 ? history.back() : go('home', {}, 'none')),
  tab: (el) => go(el.dataset.route),
  go: (el) => go(el.dataset.route),
  dd: () => { S.ui.dd = !S.ui.dd; render(); },
  'pick-pet': (el) => {
    setActive(el.dataset.id);
    S.ui.dd = false;
    if (['reading', 'capture'].includes(S.route.name)) go('home', {}, 'replace'); else render();
  },
  'add-pet': () => {
    S.ui.setup = { sp: S.ui.setup.sp, name: '', photo: null, answers: [null, null, null], err: '' };
    go('setup');
  },
  'setup-sp': (el) => { S.ui.setup.sp = el.dataset.sp; S.ui.setup.answers = [null, null, null]; render(); },
  'setup-q': (el) => {
    const q = +el.dataset.q, a = +el.dataset.ans;
    S.ui.setup.answers[q] = S.ui.setup.answers[q] === a ? null : a;
    render();
  },
  'setup-photo': () => pickPhoto((d) => { S.ui.setup.photo = d; render(); }),
  'setup-save': async () => {
    const st = S.ui.setup;
    const name = st.name.trim();
    if (!name) { st.err = 'Give your pet a name first.'; render(); const i = $('#pn'); if (i) i.focus(); return; }
    const pet = { id: uid(), name: name.slice(0, 24), sp: st.sp, voice: 'auto', photo: st.photo, profile: { answers: [...st.answers] }, model: { bias: {}, assoc: {}, samples: [] }, createdAt: Date.now() };
    S.pets.push(pet);
    await db.put('pets', pet);
    setActive(pet.id);
    S.ui.setup = { sp: st.sp, name: '', photo: null, answers: [null, null, null], err: '' };
    go('home', {}, S.pets.length === 1 ? 'replace' : 'push');
    toast(`${pet.name} is all set.`);
  },
  cap: (el) => {
    const m = el.dataset.mode;
    if (m === 'upload') { $('#up').click(); return; }
    S.ui.mode = m;
    go('capture');
  },
  'cap-mode': (el) => {
    if (media.rec && media.rec.state === 'recording') return;
    S.ui.mode = el.dataset.mode;
    stopCapture();
    render();
  },
  'cap-upload': () => $('#up').click(),
  chip: (el) => {
    const id = el.dataset.id, i = S.ui.chips.indexOf(id);
    if (i >= 0) S.ui.chips.splice(i, 1); else S.ui.chips.push(id);
    el.classList.toggle('on', i < 0);
    const n = $('details.chipbox summary .note');
    if (n) n.textContent = (S.ui.chips.length || 'none') + ' picked';
  },
  'rec-toggle': () => toggleRecording(),
  'open-reading': (el) => go('reading', { id: el.dataset.id }),
  speak: (el) => {
    const r = readingOf(el.dataset.id);
    if (!r) return;
    const { pid, text } = lineOfReading(r);
    if (!speak(text, pid)) toast('Speech is not available in this browser.');
  },
  fb: (el) => {
    const r = readingOf(el.dataset.id);
    if (!r) return;
    if (el.dataset.v === 'wrong') { openSheet({ type: 'mood', id: r.id }); return; }
    const pet = petOf(r);
    learn(pet, r, el.dataset.v);
    db.put('pets', pet); db.put('readings', r);
    render();
  },
  'fb-wrong': (el) => {
    const r = readingOf(el.dataset.id);
    const pet = petOf(r);
    learn(pet, r, 'wrong', el.dataset.m);
    db.put('pets', pet); db.put('readings', r);
    S.ui.sheet = null;
    render();
  },
  'ctx-sheet': (el) => openSheet({ type: 'context', id: el.dataset.id }),
  'ctx-save': async (el) => {
    const r = readingOf(el.dataset.id);
    r.context = sheetText();
    await reinterpret(r);
    S.ui.sheet = null;
    render();
    toast('Took another look with your note.');
  },
  'name-sheet': (el) => openSheet({ type: 'name', id: el.dataset.id, mood: readingOf(el.dataset.id).result.mood }),
  'sheet-mood': (el) => {
    S.ui.sheet.mood = el.dataset.m;
    document.querySelectorAll('.sheet .chp').forEach((b) => b.classList.toggle('on', b.dataset.m === el.dataset.m));
  },
  'card-save': async (el) => {
    const r = readingOf(el.dataset.id);
    const pet = petOf(r);
    const label = sheetText();
    if (!label) { toast('Give it a name first.'); return; }
    let card = S.cards.find((c) => c.petId === pet.id && similarity(r.sound.emb, c.embedding) >= MATCH);
    if (card) { mergeEmbedding(card, r.sound.emb); toast(`Added to "${card.label}".`); }
    else {
      card = { id: uid(), petId: pet.id, label: label.slice(0, 30), mood: S.ui.sheet.mood || r.result.mood, embedding: { b: [...r.sound.emb.b], lp: r.sound.emb.lp, ld: r.sound.emb.ld }, n: 1, createdAt: Date.now() };
      S.cards.push(card);
      toast(`Saved "${card.label}".`);
    }
    r.savedCard = card.label;
    await db.put('cards', card); await db.put('readings', r);
    S.ui.sheet = null;
    render();
  },
  'card-sheet': (el) => openSheet({ type: 'card', id: el.dataset.id }),
  'card-rename': async (el) => {
    const c = S.cards.find((x) => x.id === el.dataset.id);
    const label = sheetText();
    if (c && label) { c.label = label.slice(0, 30); await db.put('cards', c); }
    S.ui.sheet = null; render();
  },
  'card-del': async (el) => {
    S.cards = S.cards.filter((c) => c.id !== el.dataset.id);
    await db.del('cards', el.dataset.id);
    S.ui.sheet = null; render();
  },
  'voice-set': (el) => {
    const pet = activePet(S);
    pet.voice = el.dataset.id;
    db.put('pets', pet);
    render();
  },
  'voice-preview': () => {
    const pet = activePet(S);
    const mood = lastMood(pet);
    const pid = resolvePersona(pet.voice, pet.sp, mood, null);
    speak(lineFor({ persona: pid, sp: pet.sp, moodId: mood, name: pet.name }), pid) || toast('Speech is not available in this browser.');
  },
  log: async (el) => {
    const pet = activePet(S);
    const entry = { id: uid(), petId: pet.id, t: el.dataset.t, ts: Date.now() };
    S.logs.push(entry);
    await db.put('logs', entry);
    toast(`Logged for ${pet.name}.`);
    render();
  },
  backup: async () => {
    download(buildBackup(S), backupFileName());
    S.settings.lastBackup = Date.now();
    await saveAllSettings();
    toast('Backup downloaded. Keep the file somewhere safe.');
    render();
  },
  import: () => { const i = $('#imp'); i.value = ''; i.click(); },
  'import-go': async (el) => {
    const out = applyBackup(S, S.ui.pendingImport, el.dataset.mode);
    await db.replaceAll(out);
    Object.assign(S, out);
    if (!S.pets.some((p) => p.id === S.activeId)) S.activeId = S.pets[0] ? S.pets[0].id : null;
    S.settings.activeId = S.activeId;
    await saveAllSettings();
    S.ui.sheet = null; S.ui.pendingImport = null;
    toast('Backup imported.');
    go(S.pets.length ? 'home' : 'welcome', {}, 'replace');
  },
  'toggle-rem': async () => { S.settings.reminders = S.settings.reminders === false; await saveAllSettings(); render(); },
  'parent-sheet': () => openSheet({ type: 'parent' }),
  'parent-save': async () => { S.settings.parent = sheetText().slice(0, 30); await saveAllSettings(); S.ui.sheet = null; render(); },
  'edit-pet': (el) => openSheet({ type: 'editpet', id: el.dataset.id }),
  'edit-photo': (el) => {
    const p = S.pets.find((x) => x.id === el.dataset.id);
    pickPhoto((d) => { p.photo = d; db.put('pets', p); render(); });
  },
  'pet-save': async (el) => {
    const p = S.pets.find((x) => x.id === el.dataset.id);
    p.name = (sheetText() || p.name).slice(0, 24);
    await db.put('pets', p);
    S.ui.sheet = null; render();
  },
  'pet-del': (el) => {
    const p = S.pets.find((x) => x.id === el.dataset.id);
    openSheet({ type: 'confirm', title: `Delete ${p.name}?`, text: `This removes ${p.name}, their readings and saved sounds from this device. Download a backup first if you might want them back.`, action: 'pet-del-go', id: p.id, label: `Delete ${p.name}` });
  },
  'pet-del-go': async (el) => {
    const id = el.dataset.id;
    await Promise.all([
      db.del('pets', id),
      ...S.readings.filter((r) => r.petId === id).map((r) => db.del('readings', r.id)),
      ...S.cards.filter((c) => c.petId === id).map((c) => db.del('cards', c.id)),
      ...S.logs.filter((l) => l.petId === id).map((l) => db.del('logs', l.id)),
    ]);
    S.pets = S.pets.filter((p) => p.id !== id);
    S.readings = S.readings.filter((r) => r.petId !== id);
    S.cards = S.cards.filter((c) => c.petId !== id);
    S.logs = S.logs.filter((l) => l.petId !== id);
    if (S.activeId === id) setActive(S.pets[0] ? S.pets[0].id : null);
    S.ui.sheet = null;
    go(S.pets.length ? 'profile' : 'welcome', {}, 'replace');
  },
  'close-sheet': () => { S.ui.sheet = null; render(); },
};

const INPUT = {
  'setup-name': (v) => { S.ui.setup.name = v; S.ui.setup.err = ''; const e = $('.err'); if (e) e.remove(); },
  ctx: (v) => { S.ui.ctx = v; },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const h = ACT[el.dataset.a];
  if (h) h(el, e);
});
document.addEventListener('input', (e) => {
  const k = e.target.dataset && e.target.dataset.in;
  if (k && INPUT[k]) INPUT[k](e.target.value);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.in === 'setup-name') ACT['setup-save']();
  if (e.key === 'Escape' && S.ui.sheet) ACT['close-sheet']();
});

// uploaded clips and backups
$('#up').addEventListener('change', (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (!activePet(S)) { toast('Add a pet first.'); return; }
  if (f.size > 60 * 1024 * 1024) { toast('That file is too large. Try a clip under 60 MB.'); return; }
  processClip({ blob: f, kind: f.type.startsWith('video') ? 'video' : 'audio', file: f });
});
$('#imp').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const clean = validateBackup(JSON.parse(await f.text()));
    S.ui.pendingImport = clean;
    openSheet({ type: 'import', counts: { pets: clean.pets.length, readings: clean.readings.length, cards: clean.cards.length } });
  } catch (err) {
    toast(err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message);
  }
});

// ---- boot ----------------------------------------------------------------------------------
async function boot() {
  const data = await db.loadAll();
  Object.assign(S, data);
  S.activeId = S.settings.activeId && S.pets.some((p) => p.id === S.settings.activeId) ? S.settings.activeId : S.pets[0] ? S.pets[0].id : null;
  S.route = { name: S.pets.length ? 'home' : 'welcome' };
  history.replaceState(S.route, '');
  render();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!db.status.ok) toast('Storage is blocked here, so nothing will be saved after you close this tab.');
}
boot();
