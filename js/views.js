// Pure view functions: state in, HTML string out. No DOM access, so they can be tested in Node.
import { icon as I } from './icons.js';
import { SPECIES, THEMES, APP_NAME, HEALTH, personasFor, personaName, findPersona } from './species.js';
import { lineFor, resolvePersona } from './voice.js';
import { computeReminders, weekCounts, moodShare, insights, streakDays, weekCareCounts } from './reminders.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PHOTO_OK = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const safePhoto = (p) => (typeof p === 'string' && PHOTO_OK.test(p) ? p : null);

export const activePet = (S) => S.pets.find((p) => p.id === S.activeId) || S.pets[0] || null;
export function contextPet(S) {
  if (S.route.name === 'reading') {
    const r = S.readings.find((x) => x.id === S.route.id);
    const p = r && S.pets.find((x) => x.id === r.petId);
    if (p) return p;
  }
  return activePet(S);
}
export function themeFor(S) {
  if (S.route.name === 'setup') return THEMES[S.ui.setup.sp];
  const p = contextPet(S);
  return THEMES[p ? p.sp : 'dog'];
}

const dayLabel = (ts, now = Date.now()) => {
  const d = new Date(ts);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const diff = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 864e5);
  if (diff === 0) return `Today, ${t}`;
  if (diff === 1) return `Yesterday, ${t}`;
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${t}`;
};

export function avatar(p, size = 34) {
  const ph = safePhoto(p.photo);
  const bg = ph ? `background-image:url('${ph}')` : `background:${THEMES[p.sp].S}`;
  return `<span class="av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px;${bg}">${ph ? '' : esc(p.name[0] || '?')}</span>`;
}

export function ring(size, th, { photo = null, letter = '', bg = '#fff', quiet = false } = {}) {
  let o = `<svg class="ring${quiet ? ' quiet' : ''}" width="${size}" height="${size}" viewBox="0 0 160 160" aria-hidden="true">`;
  for (let i = 0; i < 60; i++) {
    const l = Math.round(5 + 16 * Math.abs(Math.sin(i * 0.55) * Math.cos(i * 0.19)));
    o += `<g transform="rotate(${i * 6} 80 80)"><line class="lv" x1="80" x2="80" y1="${30 - l}" y2="30" stroke="${i % 7 === 0 ? th.SL : th.S2}" stroke-width="2.8" stroke-linecap="round" style="animation-delay:${(i % 10) * 0.09}s"/></g>`;
  }
  o += `<circle cx="80" cy="80" r="42" fill="${bg}"/>`;
  const ph = safePhoto(photo);
  if (ph) o += `<defs><clipPath id="cp"><circle cx="80" cy="80" r="42"/></clipPath></defs><image href="${ph}" x="38" y="38" width="84" height="84" preserveAspectRatio="xMidYMid slice" clip-path="url(#cp)"/>`;
  else o += `<text x="80" y="91" text-anchor="middle" font-size="32" font-weight="500" fill="#0E0F12">${esc(letter)}</text>`;
  return o + '</svg>';
}

const subHeader = (title, right = '', back = true) =>
  `<div class="sh">${back ? `<button class="cb g" data-a="back" aria-label="Back">${I('back')}</button>` : '<span class="cb" style="visibility:hidden"></span>'}<b>${esc(title)}</b>${right || '<span class="cb" style="visibility:hidden"></span>'}</div>`;

export function nav(S) {
  const cur = S.route.name;
  const on = (names) => (names.includes(cur) ? ' on' : '');
  const item = (route, names, ic, label) => `<button class="nv${on(names)}" data-a="tab" data-route="${route}" aria-label="${label}">${I(ic, 21)}</button>`;
  return `<nav class="nvw" aria-label="Main"><div class="nvb">${item('home', ['home', 'capture', 'analyzing', 'reading'], 'home', 'Home')}${item('voices', ['voices'], 'music', 'Voices')}${item('journal', ['journal'], 'chart', 'Journal')}${item('profile', ['profile', 'dictionary'], 'user', 'Profile')}</div></nav>`;
}

// ---- welcome -----------------------------------------------------------------------
export function welcomeView() {
  const th = THEMES.dog;
  return `<div class="screen welcome"><div class="hero" style="background:${th.S}"><div class="logo">${APP_NAME.slice(0, 3)}<span>${APP_NAME.slice(3)}</span></div><div class="paw">${I('paw', 30)}</div><div class="rg">${ring(200, { S2: '#fff', SL: th.SL }, { letter: 'P', bg: '#fff', quiet: false })}</div><svg class="blob" viewBox="0 0 300 70" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40 C30 8 62 58 112 38 S190 4 240 30 S290 26 300 18 V70 H0 Z" fill="#fff"/></svg></div><div class="wtext"><div class="dots"><i></i><i></i><i></i></div><h1>Understand<br>your pet</h1><p class="sub" style="margin-bottom:20px">Record a sound, add a little context, and learn what your dog or cat means over time. Everything stays on your device.</p><button class="swipe" data-a="start"><span class="knob">${I('paw', 22)}</span><span class="lab">Get started</span><span style="padding-right:12px">${I('chevronRight', 20)}</span></button></div></div>`;
}

// ---- add a pet ---------------------------------------------------------------------
export function setupView(S) {
  const st = S.ui.setup;
  const sp = SPECIES[st.sp];
  const th = THEMES[st.sp];
  const cards = ['dog', 'cat']
    .map((k) => {
      const on = st.sp === k;
      return `<button class="cd${on ? ' sel' : ''}" data-a="setup-sp" data-sp="${k}" style="background:${k === 'dog' ? '#B4DDF6' : '#CFC4FA'}"><div class="top-r"><div><div class="ttl" style="font-size:15px">${SPECIES[k].label}</div><div class="sm">${SPECIES[k].sound.blurb}</div></div><span class="tick">${I(on ? 'check' : 'plus', 14)}</span></div><div class="in" style="height:54px">${I('paw', 28)}</div></button>`;
    })
    .join('');
  const qs = sp.questions
    .map((q, qi) => `<div class="q">${esc(q.q)}</div><div class="chip-row">${q.opts.map((o, ai) => `<button class="pl sm${st.answers[qi] === ai ? ' on' : ''}" data-a="setup-q" data-q="${qi}" data-ans="${ai}">${esc(o.l)}</button>`).join('')}</div>`)
    .join('');
  const ph = safePhoto(st.photo);
  const first = S.pets.length === 0;
  return `<div class="screen">${subHeader(first ? 'Set up' : 'Add a pet', `<span class="pl sm">${first ? 'First pet' : 'New pet'}</span>`, !first)}<div class="bd"><div class="blk"><h1 class="big-h">What kind of pet is it?</h1><div class="cg" style="margin-top:12px">${cards}</div><div style="display:flex;align-items:center;gap:12px;margin-top:12px"><button class="phbtn${ph ? ' has' : ''}" data-a="setup-photo" aria-label="Add a photo" style="${ph ? `background-image:url('${ph}')` : ''}">${ph ? '' : I('camera', 22) + 'Photo'}</button><div class="field"><label for="pn">Name</label><input id="pn" data-in="setup-name" maxlength="24" autocomplete="off" placeholder="Your ${sp.noun}'s name" value="${esc(st.name)}"></div></div>${st.err ? `<div class="err">${esc(st.err)}</div>` : ''}</div><div class="blk"><div class="h"><b>A few quick questions</b><span>Made for ${sp.plural}</span></div>${qs}<p class="note" style="margin:14px 0">These just give ${esc(st.name || 'your ' + sp.noun)} a head start. Every reading you confirm teaches Pawsense more.</p><button class="pl s big" data-a="setup-save">${first ? 'Add my ' + sp.noun : 'Add my ' + sp.noun}</button></div></div></div>`;
}

// ---- home --------------------------------------------------------------------------
export function homeView(S) {
  const pet = activePet(S);
  const sp = SPECIES[pet.sp];
  const th = THEMES[pet.sp];
  const mine = S.readings.filter((r) => r.petId === pet.id).sort((a, b) => b.ts - a.ts);
  const reminder = S.settings.reminders === false ? null : computeReminders({ pet, logs: S.logs, readings: S.readings, settings: S.settings })[0];
  const dd = S.ui.dd
    ? `<div class="ddp">${S.pets.map((p) => `<button class="it${p.id === pet.id ? ' on' : ''}" data-a="pick-pet" data-id="${esc(p.id)}">${avatar(p, 34)}<span style="flex:1"><b>${esc(p.name)}</b><small>${SPECIES[p.sp].label}${p.id === pet.id ? ' · active' : ''}</small></span>${p.id === pet.id ? I('check', 18) : ''}</button>`).join('')}<button class="it" data-a="add-pet" style="color:var(--mut)"><span class="cb g">${I('plus', 18)}</span>Add a pet</button></div>`
    : '';
  const cap = [['video', 'video', 'Video'], ['voice', 'mic', 'Voice'], ['upload', 'upload', 'Upload']]
    .map(([m, ic, l]) => `<button class="cap${S.ui.mode === m ? ' on' : ''}" data-a="cap" data-mode="${m}"><i>${I(ic, 18)}</i>${l}</button>`)
    .join('');
  const card = (r, i) => {
    const m = sp.moods[r.result.mood];
    return `<button class="cd" data-a="open-reading" data-id="${esc(r.id)}" style="background:${th.cc[i % 3]}"><div class="top-r"><div><div class="ttl">${esc(r.result.low ? 'Not sure yet' : m.name)}</div><div class="sm">${I('sparkles', 12)} ${r.result.conf}% sure</div></div><span class="tick">${I('play', 14)}</span></div><div class="in">${ring(80, th, { photo: pet.photo, letter: pet.name[0], bg: th.SL, quiet: true })}</div><div class="sm" style="margin-top:6px">${esc(dayLabel(r.ts))}</div></button>`;
  };
  const recent = mine.length
    ? `<div class="cg">${mine.slice(0, 2).map(card).join('')}</div>`
    : `<div class="empty"><b>Record ${esc(pet.name)}'s first sound</b>Tap Video or Voice above, or choose a file, and Pawsense will take a first look.</div>`;
  const rem = reminder
    ? `<div class="blk"><div class="row"><span class="cb">${I(reminder.icon, 18)}</span><div class="t" style="font-size:12px;line-height:1.4">${esc(reminder.text)}</div><button class="pl s sm" data-a="log" data-t="${reminder.type}">${esc(reminder.action)}</button></div></div>`
    : '';
  return `<div class="screen"><div class="top"><div class="petrow"><button class="petsel" data-a="dd" aria-expanded="${S.ui.dd ? 'true' : 'false'}">${avatar(pet, 38)}<span><small>Your ${sp.noun}</small><b>${esc(pet.name)} ${I(S.ui.dd ? 'chevronUp' : 'chevronDown', 14)}</b></span></button><button class="cb" data-a="tab" data-route="profile" aria-label="Backup and settings">${I('download', 18)}</button></div>${dd}<div class="title">For ${esc(pet.name)}</div><div class="askbar">${I('message', 18)}<input data-in="ctx" aria-label="What just happened?" placeholder="What just happened? Add context…" value="${esc(S.ui.ctx)}" maxlength="200"><button class="cb k" data-a="cap" data-mode="voice" aria-label="Record voice">${I('mic', 18)}</button></div></div><div class="bd"><div class="blk"><div class="h"><b>Capture</b><span>Up to 15 sec</span></div><div class="capture">${cap}</div></div><div class="blk"><div class="h"><b>Recent readings</b><button class="note" data-a="tab" data-route="journal">View all</button></div>${recent}</div>${rem}</div>${nav(S)}</div>`;
}

// ---- capture -----------------------------------------------------------------------
export function captureView(S) {
  const pet = activePet(S);
  const sp = SPECIES[pet.sp];
  const th = THEMES[pet.sp];
  const video = S.ui.mode === 'video';
  const stage = video
    ? `<div class="stage"><span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span><span class="stat" id="stat"><i></i><span id="stattxt">Starting camera…</span></span><video id="live" autoplay muted playsinline></video><div class="msg" id="capmsg"></div></div>`
    : `<div class="stage voicestage" style="background:var(--SL);color:var(--tx)"><div id="liveRing">${ring(200, th, { photo: pet.photo, letter: pet.name[0], bg: '#fff' })}</div><span class="stat" id="stat" style="background:rgba(255,255,255,.7)"><i></i><span id="stattxt">Starting microphone…</span></span><div class="msg" id="capmsg" style="color:var(--mut)">Listening for ${sp.sound.card}s, whines and body noises</div></div>`;
  const groups = sp.chips
    .map((g) => `<div class="gl">${esc(g.label)}</div><div class="chip-row">${g.opts.map(([id, l]) => `<button class="pl sm chp${S.ui.chips.includes(id) ? ' on' : ''}" data-a="chip" data-id="${id}">${esc(l)}</button>`).join('')}</div>`)
    .join('');
  return `<div class="screen">${subHeader('Capture · ' + pet.name, '<span class="cb" style="visibility:hidden"></span>')}<div class="bd" style="padding-top:12px"><div class="blk" style="display:flex;gap:6px;justify-content:center"><button class="pl sm${video ? ' on' : ''}" data-a="cap-mode" data-mode="video">${I('video', 14)} Video</button><button class="pl sm${!video ? ' on' : ''}" data-a="cap-mode" data-mode="voice">${I('mic', 14)} Voice only</button><button class="pl sm" data-a="cap-upload">${I('upload', 14)} Choose a file</button></div><div class="blk">${stage}<div class="ctl"><button class="recbtn" id="recbtn" data-a="rec-toggle" aria-label="Start recording"><i></i></button></div><div class="timer" id="timer">Tap to record, up to 15 seconds</div></div><div class="blk"><div class="ctxbox"><label class="note" for="ctxin">Context (optional)</label><textarea id="ctxin" data-in="ctx" maxlength="200" placeholder="What just happened? For example: a car pulled up outside">${esc(S.ui.ctx)}</textarea></div></div><div class="blk"><details class="chipbox"${S.ui.chips.length ? ' open' : ''}><summary>Body-language check (optional)<span class="note">${S.ui.chips.length || 'none'} picked</span></summary>${groups}</details></div></div></div>`;
}

export function analyzingView(S) {
  const pet = activePet(S);
  const th = THEMES[pet.sp];
  return `<div class="screen"><div class="bd" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:70dvh"><div>${ring(200, th, { photo: pet.photo, letter: pet.name[0], bg: th.SL })}</div><div class="mood">Listening to ${esc(pet.name)}…</div><p class="note center" style="max-width:260px">Checking the sound, the movement and what you told me, then comparing with what I know about ${esc(pet.name)}.</p><p class="note center" id="chknote" style="max-width:280px"></p></div></div>`;
}

// Shown when the person/pet check hears or sees a person instead of the pet.
export function notPetView(S) {
  const pet = activePet(S);
  const p = S.pending;
  if (!pet || !p) return homeView(S);
  const sp = SPECIES[pet.sp];
  const th = THEMES[pet.sp];
  const v = (p.check && p.check.verdict) || 'nopet';
  const why = p.check && p.check.reason ? esc(p.check.reason) : 'That did not look or sound like a pet.';
  const name = esc(pet.name);
  const title = v === 'human' ? `That doesn’t sound like ${name}`
    : v === 'silent' ? 'I couldn’t hear anything'
    : v === 'error' ? 'I couldn’t check that clip'
    : `I couldn’t find ${name} in that clip`;
  const tip = v === 'silent'
    ? `Hold the phone close to ${name} and wait for a sound before you stop recording.`
    : v === 'error'
      ? 'Check your connection and try again. The first check loads a small model.'
      : `Record ${name} close to the microphone or on camera, with nobody talking. A person copying a ${sp.label.toLowerCase()} won’t be read either.`;
  const icon = v === 'silent' ? 'volume' : v === 'human' ? 'user' : 'search';
  return `<div class="screen"><div class="bd" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:80dvh;text-align:center">
    <div class="cb" style="width:84px;height:84px;background:${th.SL}">${I(icon, 38)}</div>
    <div class="mood">${title}</div>
    <p class="sub" style="max-width:290px;margin:0">${why} Pawsense only reads ${sp.label.toLowerCase()}s, so there is no reading this time.</p>
    <p class="note" style="max-width:290px">${tip}</p>
    <button class="pl k big" data-a="notpet-retry" style="max-width:300px">Try again</button>
    <button class="pl outline big" data-a="notpet-override" style="max-width:300px">It really is ${esc(pet.name)}</button>
  </div></div>`;
}

// ---- reading -----------------------------------------------------------------------
export function readingView(S) {
  const r = S.readings.find((x) => x.id === S.route.id);
  const pet = r && S.pets.find((p) => p.id === r.petId);
  if (!r || !pet) return homeView(S);
  const sp = SPECIES[pet.sp];
  const th = THEMES[pet.sp];
  const mood = sp.moods[r.result.mood];
  const health = r.result.health || { level: 'none', reasons: [] };
  const personaId = resolvePersona(pet.voice, pet.sp, r.result.mood, health);
  const persona = findPersona(personaId, pet.sp);
  const line = lineFor({ persona: personaId, sp: pet.sp, moodId: r.result.mood, name: pet.name, now: new Date(r.ts), low: r.result.low });
  const forced = health.level !== 'none' && pet.voice !== 'auto' && pet.voice !== 'paw';
  const quoted = !(r.result.low || health.level !== 'none' || persona.id === 'paw' || persona.id === 'poet');
  const ev = r.result.evidence.map((e) => `<div class="ev"><span class="k">${esc(e.k)}</span><span class="v">${esc(e.t)}${e.tag ? ` <span class="tag">${e.tag}</span>` : ''}</span></div>`).join('');
  const alts = r.result.alts && r.result.alts.length ? `<p class="note center" style="margin:6px 0 0">Could also be: ${r.result.alts.map((a) => `${esc(sp.moods[a.mood].name.toLowerCase())} (${a.p}%)`).join(', ')}</p>` : '';
  const warn =
    health.level !== 'none'
      ? `<div class="blk"><div class="warn ${health.level}">${I('alert', 20)}<div><b>${health.level === 'urgent' ? 'Please contact a vet now' : 'Worth keeping an eye on'}</b><small>${esc(health.level === 'urgent' ? (pet.sp === 'cat' ? 'Straining in the litter box or producing little or no urine can be an emergency, especially in male cats.' : 'This sounds like it could be an emergency.') : `This could be worth a call to your vet, especially if it keeps happening or ${pet.name} is not acting like themselves.`)} ${esc(HEALTH.disclaimer)}</small></div></div></div>`
      : '';
  let fb;
  if (!r.feedback) {
    fb = `<div class="note" style="margin-bottom:8px">Did that sound right? This is how ${esc(pet.name)} teaches me.</div><div style="display:flex;gap:6px">${[['spot', 'check', 'Spot on'], ['close', 'minus', 'Close'], ['wrong', 'x', 'Not quite']].map(([v, ic, l]) => `<button class="pl" style="flex:1;justify-content:center" data-a="fb" data-v="${v}" data-id="${esc(r.id)}">${I(ic, 16)}${l}</button>`).join('')}</div>`;
  } else {
    const fm = sp.moods[r.feedback.mood];
    fb = `<div class="thanks">${I('check', 20)}<div style="flex:1">${r.feedback.verdict === 'wrong' ? `Noted: that was ${esc(fm.name.toLowerCase())}.` : 'Thanks.'} ${esc(pet.name)}'s profile just learned from that.</div></div>`;
    if (r.sound && r.sound.emb) {
      fb += r.savedCard
        ? `<p class="note" style="margin-top:8px">Saved to your ${esc(sp.sound.dict.toLowerCase())} as "${esc(r.savedCard)}".</p>`
        : `<button class="pl s big" style="margin-top:8px" data-a="name-sheet" data-id="${esc(r.id)}">Name this ${sp.sound.card}</button>`;
    }
  }
  return `<div class="screen">${subHeader('Reading · ' + pet.name)}<div class="bd"><div class="blk"><div class="ringwrap">${ring(190, th, { photo: pet.photo, letter: pet.name[0], bg: th.SL })}</div><div class="pct">${r.result.conf}%</div><div class="note center" style="margin:2px 0 6px">${r.result.low ? 'confidence, not much to go on' : 'confident it is'}</div><div class="mood">${esc(r.result.low ? 'Not sure yet' : mood.name)}</div>${r.result.low ? `<p class="note center" style="margin:4px 0 0">Leaning towards ${esc(mood.name.toLowerCase())}</p>` : alts}</div>${warn}<div class="blk center"><button class="pl k" data-a="tab" data-route="voices">${I(persona.icon, 16)} ${esc(personaName(persona, pet.sp))}${pet.voice === 'auto' ? ' · auto' : ''} ${I('chevronDown', 14)}</button>${forced ? `<p class="note" style="margin:6px 0 0">Plain voice used because this may be a health concern.</p>` : ''}<div class="quote">${quoted ? '“' : ''}${esc(line)}${quoted ? '”' : ''}</div><button class="pl s" data-a="speak" data-id="${esc(r.id)}">${I('volume', 18)} Read it aloud</button></div><div class="blk"><div class="card"><div class="h" style="margin-bottom:8px"><b style="font-size:15px">Why I think so</b><span>${esc(dayLabel(r.ts))}</span></div>${ev}</div></div><div class="blk">${fb}</div><div class="blk"><button class="pl outline big" data-a="ctx-sheet" data-id="${esc(r.id)}">${I('edit', 16)} Add context and re-read</button></div></div>${nav(S)}</div>`;
}

// ---- voices ------------------------------------------------------------------------
export function voicesView(S) {
  const pet = activePet(S);
  const sp = SPECIES[pet.sp];
  const th = THEMES[pet.sp];
  const last = S.readings.filter((r) => r.petId === pet.id).sort((a, b) => b.ts - a.ts)[0];
  const moodId = last ? last.result.mood : pet.sp === 'dog' ? 'anticipation' : 'food';
  const pid = resolvePersona(pet.voice, pet.sp, moodId, null);
  const sample = lineFor({ persona: pid, sp: pet.sp, moodId, name: pet.name });
  const cards = personasFor(pet.sp)
    .map((p, i) => {
      const on = pet.voice === p.id;
      return `<button class="cd${on ? ' sel' : ''}" data-a="voice-set" data-id="${p.id}" style="background:${th.cc[i % 3]}"><div class="top-r"><div><div class="ttl">${esc(personaName(p, pet.sp))}</div><div class="sm">${esc(p.tag)}</div></div><span class="tick">${I(on ? 'check' : 'plus', 14)}</span></div><div class="in" style="height:58px">${I(p.icon, 28)}</div></button>`;
    })
    .join('');
  return `<div class="screen">${subHeader('Voices', '', false)}<div class="bd"><div class="blk"><h1 class="big-h">Choose a voice</h1><p class="sub">Each pet keeps its own voice. This is ${esc(pet.name)}'s.</p><div class="cg">${cards}</div></div><div class="blk"><div class="row" style="align-items:flex-start">${I('message', 20)}<div class="t"><span>Preview${pet.voice === 'auto' ? ' · auto picked ' + esc(personaName(findPersona(pid, pet.sp), pet.sp)) : ''}</span><div style="white-space:pre-line;margin-top:2px">${esc(sample)}</div></div></div><button class="pl s big" data-a="voice-preview">${I('volume', 18)} Hear it</button></div></div>${nav(S)}</div>`;
}

// ---- journal -----------------------------------------------------------------------
export function journalView(S) {
  const pet = activePet(S);
  const sp = SPECIES[pet.sp];
  const wk = weekCounts(S.readings, pet.id);
  const mx = Math.max(1, ...wk.map((d) => d.count));
  const share = moodShare(S.readings, pet.id, 30);
  const tips = insights({ pet, readings: S.readings, logs: S.logs });
  const cc = weekCareCounts(S.logs, pet.id);
  const streak = streakDays(S.readings, S.logs, pet.id);
  const list = S.readings.filter((r) => r.petId === pet.id).sort((a, b) => b.ts - a.ts).slice(0, 12);
  return `<div class="screen">${subHeader('Journal · ' + pet.name, `<span class="pl sm" title="Days in a row">${I('zap', 14)} ${streak}</span>`, false)}<div class="bd"><div class="blk"><div class="h"><b>This week</b><span>${wk.reduce((a, d) => a + d.count, 0)} readings</span></div><div class="card"><div class="wk">${wk.map((d) => `<div class="c${d.today ? ' t' : ''}"><i style="height:${Math.max(4, (d.count / mx) * 62)}px"></i>${d.label}</div>`).join('')}</div></div></div><div class="blk"><div class="h"><b>Care log</b><span>Tap to log</span></div><div class="logg">${sp.care.map((c) => `<button class="logb" data-a="log" data-t="${c.t}"><span class="cb">${I(c.icon, 18)}</span><span>${esc(c.label)}<small>${cc[c.t] || 0} this week</small></span></button>`).join('')}</div></div><div class="blk"><div class="h"><b>Moods this month</b><span>${share.total} readings</span></div>${share.total ? `<div class="card">${share.list.slice(0, 5).map((m) => `<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between"><span>${esc(sp.moods[m.mood].name)}</span><span class="note">${m.pct}%</span></div><div class="bar"><i style="width:${m.pct}%"></i></div></div>`).join('')}</div>` : `<div class="empty">No readings yet this month.</div>`}</div><div class="blk"><div class="h"><b>Patterns</b></div><div class="card">${tips.map((t) => `<div class="ev"><span class="k">${I('sparkles', 16)}</span><span class="v">${esc(t)}</span></div>`).join('')}</div></div><div class="blk"><div class="h"><b>Recent readings</b></div>${list.length ? list.map((r) => `<button class="row" style="width:100%;text-align:left" data-a="open-reading" data-id="${esc(r.id)}"><div class="t"><b>${esc(r.result.low ? 'Not sure yet' : sp.moods[r.result.mood].name)}</b><span>${esc(dayLabel(r.ts))} · ${r.result.conf}%${r.feedback ? ' · confirmed' : ''}</span></div>${I('chevronRight', 16)}</button>`).join('') : '<div class="empty">Your readings will appear here.</div>'}</div></div>${nav(S)}</div>`;
}

// ---- profile -----------------------------------------------------------------------
export function profileView(S) {
  const pet = activePet(S);
  const sp = SPECIES[pet.sp];
  const parent = S.settings.parent || 'Pet parent';
  const lb = S.settings.lastBackup;
  const days = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
  const backupNote = lb ? `Last backup ${days === 0 ? 'today' : days + ' day' + (days === 1 ? '' : 's') + ' ago'}.` : 'No backup yet. A backup is one file you can keep anywhere.';
  const cards = S.cards.filter((c) => c.petId === pet.id).length;
  return `<div class="screen">${subHeader('Profile', '', false)}<div class="bd"><div class="blk" style="background:var(--S);border-radius:28px;padding:18px;text-align:center"><span class="cb" style="width:64px;height:64px;margin-bottom:8px">${I('user', 30)}</span><div style="font-weight:500;font-size:17px">${esc(parent)}</div><div class="note" style="color:var(--dk);margin-bottom:12px">Parent of ${esc(S.pets.map((p) => p.name).join(' and '))}</div><button class="pl k" data-a="parent-sheet">${I('edit', 16)} Edit name</button></div><div class="blk"><div class="h"><b>My pets</b><span>Tap to switch</span></div>${S.pets.map((p) => `<div class="row" style="padding:8px 8px 8px 12px"><button class="petsel" style="gap:10px" data-a="pick-pet" data-id="${esc(p.id)}">${avatar(p, 36)}<span class="t" style="flex:1"><b style="display:block;font-weight:500">${esc(p.name)}</b><span style="font-size:11px;color:var(--mut);font-weight:400">${SPECIES[p.sp].label}${p.id === pet.id ? ' · active' : ''}</span></span>${p.id === pet.id ? I('check', 18) : ''}</button><button class="cb" data-a="edit-pet" data-id="${esc(p.id)}" aria-label="Edit ${esc(p.name)}">${I('edit', 16)}</button></div>`).join('')}<button class="row" style="width:100%;color:var(--mut)" data-a="add-pet">${I('plus', 18)} Add a pet</button></div><div class="blk"><button class="row" style="width:100%;text-align:left" data-a="go" data-route="dictionary"><span class="cb">${I('wave', 18)}</span><span class="t"><b>${sp.sound.dict}</b><span>${cards} saved for ${esc(pet.name)}</span></span>${I('chevronRight', 16)}</button></div><div class="blk"><div class="h"><b>Backup</b></div><div class="card"><p style="margin:0 0 10px">Everything Pawsense knows about your pets lives in one file you control. ${esc(backupNote)}</p><div style="display:flex;gap:8px"><button class="pl s" style="flex:1;justify-content:center" data-a="backup">${I('download', 16)} Download</button><button class="pl outline" style="flex:1;justify-content:center" data-a="import">${I('upload', 16)} Import</button></div></div></div><div class="blk"><div class="h"><b>Reminders</b></div><button class="row" style="width:100%;text-align:left" data-a="toggle-rem"><span class="cb">${I('bell', 18)}</span><span class="t"><b>Care reminders</b><span>In-app nudges for walks, play and treats</span></span><span class="pl sm ${S.settings.reminders === false ? '' : 's'}">${S.settings.reminders === false ? 'Off' : 'On'}</span></button><p class="note">Push notifications need a small server, so they are not part of this version.</p></div><div class="blk"><div class="card"><div style="display:flex;gap:10px">${I('shield', 20)}<div><b style="font-weight:500">Private by design</b><p class="note" style="margin:2px 0 0">No account, no upload. Clips are analysed on this device and then thrown away. Only the readings are kept. ${esc(HEALTH.disclaimer)}</p></div></div></div></div></div>${nav(S)}</div>`;
}

export function dictionaryView(S) {
  const pet = activePet(S);
  const sp = SPECIES[pet.sp];
  const cards = S.cards.filter((c) => c.petId === pet.id);
  return `<div class="screen">${subHeader(sp.sound.dict)}<div class="bd"><div class="blk"><p class="sub">Name a ${sp.sound.card} after a reading and Pawsense will recognise it next time, then use it in its reading of ${esc(pet.name)}.</p>${cards.length ? cards.map((c) => `<button class="row" style="width:100%;text-align:left" data-a="card-sheet" data-id="${esc(c.id)}"><span class="cb">${I('wave', 18)}</span><span class="t"><b>${esc(c.label)}</b><span>${esc(sp.moods[c.mood] ? sp.moods[c.mood].name : 'Unlabelled')} · ${c.n} saved</span></span>${I('chevronRight', 16)}</button>`).join('') : `<div class="empty"><b>Nothing here yet</b>After a reading, tap "Name this ${sp.sound.card}" to start ${esc(pet.name)}'s dictionary.</div>`}</div></div>${nav(S)}</div>`;
}

// ---- sheets ------------------------------------------------------------------------
const sheetWrap = (inner) => `<div class="backdrop" data-a="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${inner}</div>`;

export function sheetView(S) {
  const sh = S.ui.sheet;
  if (!sh) return '';
  const pet = activePet(S);
  const reading = sh.id && S.readings.find((r) => r.id === sh.id);
  const rpet = reading ? S.pets.find((p) => p.id === reading.petId) || pet : pet;
  const sp = SPECIES[rpet.sp];
  switch (sh.type) {
    case 'name':
      return sheetWrap(`<h3>Name this ${sp.sound.card}</h3><p class="note" style="margin:0 0 10px">For example "door ${sp.sound.card}" or "dinner call". It joins ${esc(rpet.name)}'s ${esc(sp.sound.dict.toLowerCase())}.</p><input class="inp" id="sh-text" maxlength="30" placeholder="Name" autocomplete="off"><div class="q" style="margin-top:14px">What does it usually mean?</div><div class="chip-row">${Object.entries(sp.moods).map(([id, m]) => `<button class="pl sm chp${(sh.mood || reading.result.mood) === id ? ' on' : ''}" data-a="sheet-mood" data-m="${id}">${esc(m.name)}</button>`).join('')}</div><button class="pl s big" style="margin-top:16px" data-a="card-save" data-id="${esc(sh.id)}">Save to dictionary</button>`);
    case 'mood':
      return sheetWrap(`<h3>What was it really?</h3><p class="note" style="margin:0 0 10px">Your answer teaches ${esc(rpet.name)}'s profile.</p><div class="chip-row">${Object.entries(sp.moods).filter(([id]) => id !== reading.result.mood).map(([id, m]) => `<button class="pl chp" data-a="fb-wrong" data-m="${id}" data-id="${esc(sh.id)}">${esc(m.name)}</button>`).join('')}</div>`);
    case 'context':
      return sheetWrap(`<h3>Add context</h3><p class="note" style="margin:0 0 10px">Tell me what was going on and I will take another look. It also helps me learn.</p><textarea class="inp" id="sh-text" rows="3" maxlength="200" placeholder="For example: the doorbell had just rung">${esc(reading.context || '')}</textarea><button class="pl s big" style="margin-top:14px" data-a="ctx-save" data-id="${esc(sh.id)}">Re-read</button>`);
    case 'parent':
      return sheetWrap(`<h3>Your name</h3><input class="inp" id="sh-text" maxlength="30" value="${esc(S.settings.parent || '')}" placeholder="Pet parent" autocomplete="off"><button class="pl s big" style="margin-top:14px" data-a="parent-save">Save</button>`);
    case 'editpet': {
      const p = S.pets.find((x) => x.id === sh.id);
      if (!p) return '';
      return sheetWrap(`<h3>Edit ${esc(p.name)}</h3><div style="display:flex;align-items:center;gap:12px;margin:10px 0"><button class="phbtn${p.photo ? ' has' : ''}" data-a="edit-photo" data-id="${esc(p.id)}" style="${safePhoto(p.photo) ? `background-image:url('${p.photo}')` : ''}" aria-label="Change photo">${safePhoto(p.photo) ? '' : I('camera', 22) + 'Photo'}</button><div class="field"><label for="sh-text">Name</label><input id="sh-text" maxlength="24" value="${esc(p.name)}"></div></div><p class="note">${SPECIES[p.sp].label}. The species is fixed so the wording and readings stay right.</p><button class="pl s big" style="margin-top:12px" data-a="pet-save" data-id="${esc(p.id)}">Save</button><button class="pl danger big" style="margin-top:8px" data-a="pet-del" data-id="${esc(p.id)}">${I('trash', 16)} Delete ${esc(p.name)}</button>`);
    }
    case 'confirm':
      return sheetWrap(`<h3>${esc(sh.title)}</h3><p class="note" style="margin:0 0 14px">${esc(sh.text)}</p><button class="pl danger big" data-a="${sh.action}" data-id="${esc(sh.id || '')}">${esc(sh.label)}</button><button class="pl outline big" style="margin-top:8px" data-a="close-sheet">Cancel</button>`);
    case 'import':
      return sheetWrap(`<h3>Import backup</h3><p class="note" style="margin:0 0 12px">Found ${sh.counts.pets} pet${sh.counts.pets === 1 ? '' : 's'}, ${sh.counts.readings} reading${sh.counts.readings === 1 ? '' : 's'} and ${sh.counts.cards} saved sound${sh.counts.cards === 1 ? '' : 's'}.</p><button class="pl s big" data-a="import-go" data-mode="merge">Add to what is here</button><button class="pl danger big" style="margin-top:8px" data-a="import-go" data-mode="replace">Replace everything on this device</button><button class="pl outline big" style="margin-top:8px" data-a="close-sheet">Cancel</button>`);
    case 'card': {
      const c = S.cards.find((x) => x.id === sh.id);
      if (!c) return '';
      return sheetWrap(`<h3>${esc(c.label)}</h3><p class="note" style="margin:0 0 10px">${c.n} saved. Rename it or remove it.</p><input class="inp" id="sh-text" maxlength="30" value="${esc(c.label)}"><button class="pl s big" style="margin-top:14px" data-a="card-rename" data-id="${esc(c.id)}">Save name</button><button class="pl danger big" style="margin-top:8px" data-a="card-del" data-id="${esc(c.id)}">${I('trash', 16)} Remove</button>`);
    }
    default:
      return '';
  }
}

export function screen(S) {
  switch (S.route.name) {
    case 'welcome': return welcomeView();
    case 'setup': return setupView(S);
    case 'capture': return captureView(S);
    case 'analyzing': return analyzingView(S);
    case 'notpet': return notPetView(S);
    case 'reading': return readingView(S);
    case 'voices': return voicesView(S);
    case 'journal': return journalView(S);
    case 'profile': return profileView(S);
    case 'dictionary': return dictionaryView(S);
    default: return homeView(S);
  }
}
