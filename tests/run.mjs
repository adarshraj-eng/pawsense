// Plain Node tests: no dependencies. Run with `npm test`.
import assert from 'node:assert/strict';
import { fft, analyzeSamples, purrScore } from '../js/audio.js';
import { frameDiff, summarizeMotion, W, H } from '../js/motion.js';
import { interpret, learn, similarity, MATCH } from '../js/engine.js';
import { SPECIES, personasFor } from '../js/species.js';
import { lineFor, resolvePersona } from '../js/voice.js';
import { buildBackup, validateBackup, applyBackup } from '../js/backup.js';
import { computeReminders, weekCounts, insights, streakDays } from '../js/reminders.js';
import { summarizeScores, judgeAudio, judgeVideo, combine, levelOf, isSilent } from '../js/guard.js';

let passed = 0;
const t = (name, fn) => {
  try {
    fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.log('FAIL  ' + name + '\n      ' + e.message);
    process.exitCode = 1;
  }
};

// ---- synthetic audio -----------------------------------------------------------
const SR = 16000;
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
function clip(seconds, bursts) {
  const x = new Float32Array(Math.round(SR * seconds));
  for (let i = 0; i < x.length; i++) x[i] = rnd() * 0.002;
  for (const b of bursts) {
    const s = Math.round(b.at * SR);
    const n = Math.round(b.dur * SR);
    for (let i = 0; i < n && s + i < x.length; i++) {
      const env = Math.sin((Math.PI * i) / n);
      let v = 0;
      for (let h = 1; h <= (b.harm || 3); h++) v += Math.sin((2 * Math.PI * b.hz * h * i) / SR) / h;
      x[s + i] += v * env * (b.amp || 0.5) * 0.6;
    }
  }
  return x;
}
const bursts = (n, hz, dur, gap, amp = 0.5) => Array.from({ length: n }, (_, i) => ({ at: 0.4 + i * gap, dur, hz, amp }));

console.log('Audio');
t('fft finds a 1 kHz tone', () => {
  const n = 1024, re = new Float32Array(n), im = new Float32Array(n);
  for (let i = 0; i < n; i++) re[i] = Math.sin((2 * Math.PI * 1000 * i) / SR);
  fft(re, im);
  let best = 1;
  for (let k = 1; k < n / 2; k++) if (re[k] ** 2 + im[k] ** 2 > re[best] ** 2 + im[best] ** 2) best = k;
  assert.ok(Math.abs((best * SR) / n - 1000) < 30);
});
t('counts four short barks and reads pitch', () => {
  const a = analyzeSamples(clip(3.5, bursts(4, 600, 0.15, 0.5)), SR);
  assert.equal(a.count, 4);
  assert.ok(Math.abs(a.pitch - 600) < 60, 'pitch ' + a.pitch);
  assert.ok(a.meanDur > 0.1 && a.meanDur < 0.25, 'dur ' + a.meanDur);
  assert.ok(a.rate > 1.5 && a.rate < 2.5, 'rate ' + a.rate);
});
t('silence gives no events', () => {
  const a = analyzeSamples(clip(3, []), SR);
  assert.equal(a.count, 0);
  assert.equal(a.emb, null);
});
t('same sound matches, different sound does not', () => {
  const a = analyzeSamples(clip(3.5, bursts(4, 600, 0.15, 0.5)), SR).emb;
  seed = 99;
  const b = analyzeSamples(clip(3.5, bursts(3, 600, 0.16, 0.6)), SR).emb;
  const c = analyzeSamples(clip(3.5, bursts(3, 180, 0.5, 0.9, 0.6)), SR).emb;
  const same = similarity(a, b);
  const diff = similarity(a, c);
  assert.ok(same >= MATCH, 'same ' + same);
  assert.ok(diff < same - 0.08, `diff ${diff} vs same ${same}`);
});
t('purr is detected, a bark is not', () => {
  const n = SR * 3, x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const am = 0.5 + 0.5 * Math.sin((2 * Math.PI * 25 * i) / SR);
    x[i] = (Math.sin((2 * Math.PI * 90 * i) / SR) * 0.6 + Math.sin((2 * Math.PI * 180 * i) / SR) * 0.3) * am * 0.15 + rnd() * 0.002;
  }
  const purr = purrScore(x, SR);
  const bark = purrScore(clip(3, bursts(4, 600, 0.15, 0.5)), SR);
  assert.ok(purr > 0.35, 'purr ' + purr);
  assert.ok(bark < 0.2, 'bark ' + bark);
});

console.log('Motion');
t('frame difference and summary', () => {
  const a = new Uint8Array(W * H), b = new Uint8Array(W * H);
  for (let y = 10; y < 20; y++) for (let x = 40; x < 50; x++) b[y * W + x] = 200;
  const d = frameDiff(a, b);
  assert.ok(d.f > 0.03 && d.cx > 0.6 && d.cx < 0.75);
  const pace = Array.from({ length: 60 }, (_, i) => ({ f: 0.15, cx: i % 8 < 4 ? 0.2 + (i % 4) * 0.12 : 0.56 - (i % 4) * 0.12, cy: 0.6 }));
  const m = summarizeMotion(pace);
  assert.ok(m.activity > 0.9 && m.pacing > 0.5, JSON.stringify(m));
  const still = summarizeMotion(Array.from({ length: 40 }, () => ({ f: 0.003, cx: 0.5, cy: 0.5 })));
  assert.ok(still.activity < 0.1 && still.pacing === 0);
});

console.log('Engine');
const dog = { id: 'd1', name: 'Biscuit', sp: 'dog', profile: { answers: [null, null, null] }, model: { bias: {}, assoc: {}, samples: [] } };
const cat = { id: 'c1', name: 'Mochi', sp: 'cat', profile: { answers: [null, null, null] }, model: { bias: {}, assoc: {}, samples: [] } };
const barks = analyzeSamples(clip(4, bursts(5, 620, 0.14, 0.45)), SR);
t('dog: short high barks, pacing, car outside reads as excited anticipation', () => {
  const r = interpret({ sp: 'dog', sound: barks, motion: { activity: 0.8, pacing: 0.7, jump: 0.5 }, chips: ['tail_wag', 'ears_up'], context: 'a car pulled up outside', hour: 18 }, dog);
  assert.equal(r.mood, 'anticipation');
  assert.ok(r.conf >= 50 && !r.low, 'conf ' + r.conf);
  assert.ok(r.evidence.length >= 4);
});
t('cat: purring, slow blink, loaf reads as content', () => {
  const sound = { duration: 5, count: 0, rate: 0, meanDur: 0, pitch: null, clarity: 0, peak: 0.03, purr: 0.6, emb: null };
  const r = interpret({ sp: 'cat', sound, motion: { activity: 0.05, pacing: 0, jump: 0 }, chips: ['slow_blink', 'loaf'], context: '', hour: 15 }, cat);
  assert.equal(r.mood, 'content');
});
t('cat: long calls and an empty bowl at dinner time reads as asking for food', () => {
  const sound = { duration: 5, count: 5, rate: 1.1, meanDur: 0.8, pitch: 760, clarity: 0.7, peak: 0.3, purr: 0, emb: null };
  const r = interpret({ sp: 'cat', sound, motion: null, chips: ['ctail_up'], context: 'the bowl is empty and it is dinner time', hour: 18 }, cat);
  assert.equal(r.mood, 'food');
});
t('nothing to go on is reported as low confidence', () => {
  const r = interpret({ sp: 'dog', sound: null, motion: null, chips: [], context: '', hour: 13 }, dog);
  assert.ok(r.low && r.conf <= 35);
});
t('health: limping and yelping raises a watch flag, litter straining is urgent for a cat', () => {
  const r1 = interpret({ sp: 'dog', sound: barks, motion: null, chips: [], context: 'he yelped and is limping', hour: 12 }, dog);
  assert.equal(r1.health.level, 'watch');
  const r2 = interpret({ sp: 'cat', sound: null, motion: null, chips: [], context: 'straining in the litter box', hour: 12 }, cat);
  assert.equal(r2.health.level, 'urgent');
  const r3 = interpret({ sp: 'dog', sound: barks, motion: { activity: 0.8, pacing: 0.7, jump: 0 }, chips: [], context: 'doorbell', hour: 12 }, dog);
  assert.equal(r3.health.level, 'none');
});
t('learning: correcting a reading shifts later readings for the same context', () => {
  const pet = JSON.parse(JSON.stringify(dog));
  const input = { sp: 'dog', sound: barks, motion: { activity: 0.8, pacing: 0.7, jump: 0 }, chips: [], context: 'someone at the door', hour: 12 };
  const r1 = interpret(input, pet);
  const reading = { sound: barks, result: r1 };
  learn(pet, reading, 'wrong', 'attention');
  learn(pet, { sound: barks, result: interpret(input, pet) }, 'wrong', 'attention');
  const r2 = interpret(input, pet);
  assert.equal(reading.feedback.verdict, 'wrong');
  assert.equal(r1.mood, 'anticipation');
  assert.equal(r2.mood, 'attention', `after two corrections it should lean to what the owner said (got ${r2.mood})`);
});
t('dictionary card match feeds the reading', () => {
  const card = { id: 'k1', petId: 'd1', label: 'Door bark', mood: 'alert', n: 3, embedding: barks.emb };
  const r = interpret({ sp: 'dog', sound: barks, motion: null, chips: [], context: '', hour: 12 }, dog, [card]);
  assert.equal(r.cardId, 'k1');
  assert.ok(r.evidence.some((e) => e.k === 'Memory' && /Door bark/.test(e.t)));
});

console.log('Voices');
t('every voice and mood gives a clean line for both species', () => {
  for (const sp of ['dog', 'cat']) {
    for (const p of personasFor(sp)) {
      for (const mood of Object.keys(SPECIES[sp].moods)) {
        const id = resolvePersona(p.id, sp, mood, null);
        const line = lineFor({ persona: id, sp, moodId: mood, name: 'Pip' });
        assert.ok(line && line.length > 10, `${sp}/${p.id}/${mood}`);
        assert.ok(!/undefined|\{name\}/.test(line), `${sp}/${p.id}/${mood}: ${line}`);
      }
    }
  }
});
t('health concerns always use the plain voice', () => {
  assert.equal(resolvePersona('zoom', 'dog', 'play', { level: 'watch' }), 'paw');
});

console.log('Backup and reminders');
t('backup round trip, merge and replace', () => {
  const S = { settings: { parent: 'Sam' }, pets: [{ ...dog, photo: null, voice: 'zoom' }], readings: [], cards: [], logs: [{ id: 'l1', petId: 'd1', t: 'walk', ts: Date.now() }] };
  const file = JSON.parse(JSON.stringify(buildBackup(S)));
  const clean = validateBackup(file);
  assert.equal(clean.pets[0].name, 'Biscuit');
  const merged = applyBackup({ settings: {}, pets: [{ ...cat, voice: 'maj' }], readings: [], cards: [], logs: [] }, clean, 'merge');
  assert.equal(merged.pets.length, 2);
  assert.equal(applyBackup({ settings: {}, pets: [], readings: [], cards: [], logs: [] }, clean, 'replace').logs.length, 1);
});
t('backup rejects strangers and bad photos', () => {
  assert.throws(() => validateBackup({ app: 'other' }));
  assert.throws(() => validateBackup({ app: 'pawsense', version: 99, pets: [], readings: [], cards: [], logs: [] }));
  const bad = { app: 'pawsense', version: 1, pets: [{ id: 'x', name: 'A', sp: 'dog', photo: 'javascript:alert(1)' }], readings: [], cards: [], logs: [] };
  assert.equal(validateBackup(bad).pets[0].photo, null);
});
t('reminders appear when care is overdue and respect the species', () => {
  const now = Date.now();
  const logs = [{ id: 'a', petId: 'd1', t: 'walk', ts: now - 4 * 864e5 }, { id: 'b', petId: 'c1', t: 'play', ts: now - 3 * 864e5 }];
  const rd = computeReminders({ pet: dog, logs, readings: [], now });
  assert.ok(/walk/i.test(rd[0].text), rd[0].text);
  const rc = computeReminders({ pet: cat, logs, readings: [], now });
  assert.ok(/play session/i.test(rc[0].text), rc[0].text);
  assert.ok(computeReminders({ pet: dog, logs: [], readings: [], now })[0].action.startsWith('Log '));
});
t('journal stats', () => {
  const now = Date.now();
  const readings = Array.from({ length: 6 }, (_, i) => ({ id: 'r' + i, petId: 'd1', ts: now - i * 3600e3 * 5, result: { mood: 'alert' }, feedback: i < 2 ? { verdict: 'spot' } : null }));
  assert.equal(weekCounts(readings, 'd1', now).length, 7);
  assert.ok(insights({ pet: dog, readings, logs: [], now }).length >= 2);
  assert.ok(streakDays(readings, [], 'd1', now) >= 1);
});

console.log('Screens');
const { screen, sheetView, themeFor } = await import('../js/views.js');
const tinyPhoto = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const mkState = () => {
  const now = Date.now();
  const d = { id: 'd1', name: 'Biscuit', sp: 'dog', voice: 'zoom', photo: tinyPhoto, profile: { answers: [1, 1, 2] }, model: { bias: {}, assoc: {}, samples: [] } };
  const c = { id: 'c1', name: 'Mochi <b>', sp: 'cat', voice: 'maj', photo: null, profile: { answers: [null, null, null] }, model: { bias: {}, assoc: {}, samples: [] } };
  const mk = (pet, id, ago, ctx, extra = {}) => {
    const sound = { duration: 6, count: 4, rate: 2, meanDur: 0.15, pitch: 600, clarity: 0.6, peak: 0.4, purr: 0, emb: barks.emb };
    const result = interpret({ sp: pet.sp, sound, motion: { activity: 0.7, pacing: 0.6, jump: 0.2 }, chips: [], context: ctx, hour: 18 }, pet, []);
    return { id, petId: pet.id, ts: now - ago, kind: 'video', sound, motion: { activity: 0.7, pacing: 0.6, jump: 0.2 }, chips: [], context: ctx, hour: 18, result, feedback: null, ...extra };
  };
  return {
    pets: [d, c],
    readings: [mk(d, 'r1', 3600e3, 'car outside'), mk(d, 'r2', 30 * 3600e3, 'the vet', { feedback: { verdict: 'spot', mood: 'fear' } }), mk(c, 'r3', 7200e3, 'limping and hiding')],
    cards: [{ id: 'k1', petId: 'd1', label: 'Door bark', mood: 'alert', n: 2, embedding: barks.emb }],
    logs: [{ id: 'l1', petId: 'd1', t: 'walk', ts: now - 5 * 864e5 }],
    settings: { parent: 'Sam', lastBackup: now - 3 * 864e5 },
    activeId: 'd1',
    route: { name: 'home' },
    ui: { dd: false, mode: 'video', ctx: 'hello "there"', chips: ['tail_wag'], sheet: null, setup: { sp: 'cat', name: '', photo: null, answers: [null, 1, null], err: 'Give your pet a name first.' } },
  };
};
t('every screen renders for a dog and a cat without errors', () => {
  const names = ['welcome', 'setup', 'home', 'capture', 'analyzing', 'voices', 'journal', 'profile', 'dictionary'];
  for (const active of ['d1', 'c1']) {
    for (const name of names) {
      const S = mkState();
      S.activeId = active;
      S.route = { name };
      const html = screen(S);
      assert.ok(html.length > 200, name);
      assert.ok(!/undefined|\[object|NaN/.test(html), `${name}/${active}: ${html.match(/.{30}(undefined|\[object|NaN).{30}/)}`);
    }
    for (const id of ['r1', 'r2', 'r3']) {
      const S = mkState();
      S.activeId = active;
      S.route = { name: 'reading', id };
      const html = screen(S);
      assert.ok(!/undefined|\[object|NaN/.test(html), `reading ${id}`);
    }
  }
});
t('home with the dropdown open lists every pet and an add option', () => {
  const S = mkState();
  S.ui.dd = true;
  const html = screen(S);
  assert.ok(html.includes('Biscuit') && html.includes('Mochi &lt;b&gt;') && html.includes('Add a pet'));
});
t('the cat screens use cat words, the dog screens use dog words', () => {
  const S = mkState();
  S.activeId = 'c1';
  S.route = { name: 'profile' };
  assert.ok(screen(S).includes('Meow dictionary'));
  S.activeId = 'd1';
  assert.ok(screen(S).includes('Bark dictionary'));
  S.route = { name: 'journal' };
  assert.ok(screen(S).includes('Walk') && !screen(S).includes('Play session'));
  S.activeId = 'c1';
  assert.ok(screen(S).includes('Play session') && !screen(S).includes('>Walk<'));
});
t('theme follows the active pet and the setup choice', () => {
  const S = mkState();
  assert.equal(themeFor(S).S, '#8FCBF0');
  S.activeId = 'c1';
  assert.equal(themeFor(S).S, '#CFC4FA');
  S.route = { name: 'setup' };
  S.ui.setup.sp = 'dog';
  assert.equal(themeFor(S).S, '#8FCBF0');
});
t('user text is escaped everywhere', () => {
  const S = mkState();
  S.activeId = 'c1';
  for (const name of ['home', 'profile', 'journal', 'voices']) {
    S.route = { name };
    const html = screen(S);
    assert.ok(!html.includes('<b>Mochi <b>'), name);
    assert.ok(!html.includes('Mochi <b>'), name);
  }
  S.route = { name: 'home' };
  assert.ok(screen(S).includes('value="hello &quot;there&quot;"'), 'quotes in the note must be escaped');
  S.pets[1].name = '<img src=x onerror=alert(1)>';
  S.route = { name: 'profile' };
  assert.ok(!screen(S).includes('<img src=x'), 'pet names must be escaped');
});
t('a health note shows a warning and uses the plain voice on the reading', () => {
  const S = mkState();
  S.activeId = 'c1';
  S.route = { name: 'reading', id: 'r3' };
  const html = screen(S);
  assert.ok(html.includes('class="warn') && html.includes('not veterinary advice'));
});
t('every sheet renders', () => {
  const S = mkState();
  const sheets = [{ type: 'name', id: 'r1' }, { type: 'mood', id: 'r1' }, { type: 'context', id: 'r1' }, { type: 'parent' }, { type: 'editpet', id: 'd1' }, { type: 'confirm', title: 'x', text: 'y', action: 'a', label: 'z' }, { type: 'import', counts: { pets: 1, readings: 2, cards: 3 } }, { type: 'card', id: 'k1' }];
  for (const sh of sheets) {
    S.ui.sheet = sh;
    const html = sheetView(S);
    assert.ok(html.includes('class="sheet"') && !/undefined|\[object/.test(html), sh.type);
  }
});

// ---- person or pet ---------------------------------------------------------------
const frame = (o) => { const f = new Array(521).fill(0); for (const [i, v] of Object.entries(o)) f[i] = v; return f; };
t('speech frames are judged human, with a plain reason', () => {
  const j = judgeAudio(summarizeScores([frame({ 0: 0.9 }), frame({ 0: 0.8, 2: 0.4 }), frame({})]));
  assert.equal(j.verdict, 'human');
  assert.equal(j.what, 'speech');
});
t('a person doing a bark is still human when speech dominates', () => {
  const j = judgeAudio(summarizeScores([frame({ 0: 0.7, 70: 0.3 }), frame({ 0: 0.6, 70: 0.35 }), frame({ 70: 0.5, 0: 0.2 })]));
  assert.equal(j.verdict, 'human');
});
t('bark and meow frames are judged a pet', () => {
  assert.equal(judgeAudio(summarizeScores([frame({ 70: 0.8 }), frame({ 69: 0.6 })])).verdict, 'pet');
  const cat = judgeAudio(summarizeScores([frame({ 78: 0.7 }), frame({})]));
  assert.equal(cat.verdict, 'pet');
  assert.match(cat.what, /cat/);
});
t('an owner talking over real barks does not block the clip', () => {
  const j = judgeAudio(summarizeScores([frame({ 0: 0.5 }), frame({ 70: 0.8 }), frame({ 70: 0.7 }), frame({ 73: 0.6 })]));
  assert.equal(j.verdict, 'pet');
});
t('noise with no speech or animal is not a pet, so no reading', () => {
  const j = judgeAudio(summarizeScores([frame({ 300: 0.9 }), frame({ 0: 0.1, 70: 0.1 })]));
  assert.equal(j.verdict, 'unsure');
  assert.equal(combine(j, null).verdict, 'nopet');
});
t('a silent recording is caught before any model runs', () => {
  assert.ok(isSilent(levelOf(new Float32Array(16000))));
  assert.ok(isSilent(levelOf(new Float32Array(16000).map(() => (Math.random() - 0.5) * 0.004))));
  assert.ok(!isSilent(levelOf(new Float32Array(16000).map((_, i) => 0.3 * Math.sin(i / 20)))));
  const r = combine({ verdict: 'silent', conf: 0, what: '' }, null);
  assert.equal(r.verdict, 'silent');
  assert.match(r.reason, /couldn't hear anything/);
  assert.equal(combine({ verdict: 'silent', conf: 0, what: '' }, { verdict: 'unsure', conf: 0, what: '' }).verdict, 'nopet');
  assert.equal(combine({ verdict: 'silent', conf: 0, what: '' }, { verdict: 'pet', conf: 0.7, what: 'a dog' }).verdict, 'pet');
});
t('video: a person and no pet is human; a pet in frame wins', () => {
  assert.equal(judgeVideo([{ person: 0.9, dog: 0, cat: 0 }, { person: 0.8, dog: 0, cat: 0 }]).verdict, 'human');
  const v = judgeVideo([{ person: 0.9, dog: 0.6, cat: 0 }, { person: 0.9, dog: 0, cat: 0 }]);
  assert.equal(v.verdict, 'pet');
  assert.equal(v.what, 'a dog');
  assert.equal(judgeVideo([{ person: 0.1, dog: 0, cat: 0 }]).verdict, 'unsure');
  assert.equal(judgeVideo([]), null);
});
t('combining sound and video', () => {
  const human = { verdict: 'human', conf: 0.9, what: 'speech' };
  const pet = { verdict: 'pet', conf: 0.8, what: 'a dog barking' };
  const person = { verdict: 'human', conf: 0.9, what: 'a person' };
  const dog = { verdict: 'pet', conf: 0.7, what: 'a dog' };
  const unsure = { verdict: 'unsure', conf: 0, what: '' };
  assert.equal(combine(human, null).verdict, 'human');
  assert.equal(combine(human, person).verdict, 'human');
  assert.equal(combine(human, dog).verdict, 'pet');
  assert.equal(combine(unsure, person).verdict, 'human');
  assert.equal(combine(pet, person).verdict, 'pet');
  assert.equal(combine({ verdict: 'pet', conf: 0.3, what: 'a dog' }, person).verdict, 'human');
  assert.equal(combine(null, null).verdict, 'nopet');
});
t('the not-a-pet screen names the pet, escapes it and offers both buttons', () => {
  const S = { pets: [{ id: 'p', name: '<b>Rex</b>', sp: 'dog' }], activeId: 'p', route: { name: 'notpet' }, ui: {}, readings: [], cards: [], logs: [], settings: {}, pending: { check: { verdict: 'human', reason: 'I mostly hear speech, not a pet.' } } };
  let html = screen(S);
  assert.ok(html.includes('data-a="notpet-retry"') && html.includes('data-a="notpet-override"'));
  assert.ok(html.includes('I mostly hear speech') && !html.includes('<b>Rex</b>'));
  for (const verdict of ['silent', 'nopet', 'error']) {
    S.pending.check = { verdict, reason: 'x' };
    html = screen(S);
    assert.ok(html.includes('notpet-override') && !/undefined|\[object|<b>Rex/.test(html), verdict);
  }
});

console.log(`\n${passed} checks passed${process.exitCode ? ', some failed' : ''}`);
