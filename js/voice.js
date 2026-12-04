// Voices: turns a reading into a line in a chosen personality, and speaks it with the free
// built-in browser speech engine. Health concerns always get the plain voice.
import { SPECIES, PERSONAS, findPersona } from './species.js';

const core = (s) => s.replace(/[.!?]+$/, '');
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const fill = (s, name) => s.replace(/\{name\}/g, name);
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];

const AUTO = {
  anticipation: 'zoom', alert: 'det', play: 'zoom', hungry: 'drama', lonely: 'drama', fear: 'paw', content: 'poet', pain: 'paw',
  food: 'drama', out: 'sir', stress: 'paw',
};

export function resolvePersona(id, sp, moodId, health) {
  if (health && health.level && health.level !== 'none') return 'paw';
  if (id !== 'auto') return findPersona(id, sp).id;
  if (moodId === 'attention') return sp === 'cat' ? 'maj' : 'sir';
  return AUTO[moodId] || 'paw';
}

export function lineFor({ persona, sp, moodId, name, now = new Date(), low = false }) {
  const mood = SPECIES[sp].moods[moodId];
  if (low) return `I cannot tell much from this one yet. Add a note or a body-language check and I will take another look, and I will learn ${name} as we go.`;
  const says = core(mood.says);
  const seed = moodId.length + now.getHours();
  switch (persona) {
    case 'zoom':
      return `Okay okay okay!! ${says}!! ${pick(['Do it now, do it now, do it now!', 'This is the best day of my life!', 'Hurry hurry hurry!'], seed)}`;
    case 'drama':
      return `Behold. ${says}. ${pick(['And yet nobody listens.', 'The suffering is immense.', 'I may never recover.'], seed)} I am wasting away.`;
    case 'sir':
      return `Pardon the interruption, but ${lower(says)}. I trust you will see to it promptly.`;
    case 'det': {
      const t = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return `${t}. ${says}. Suspect: you. Case closed.`;
    }
    case 'grump':
      return `Back in my day we sorted this out quietly. Fine. ${says}. Happy now?`;
    case 'maj':
      return `Take note. ${says}. I shall not repeat myself.`;
    case 'poet':
      return SPECIES[sp].haiku[moodId].join('\n');
    case 'paw':
    default:
      return fill(mood.meaning, name) + ' ' + mood.care;
  }
}

export function speak(text, personaId) {
  if (!('speechSynthesis' in window)) return false;
  const p = PERSONAS.find((x) => x.id === personaId) || PERSONAS[1];
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\n/g, '. '));
  u.pitch = p.pitch;
  u.rate = p.rate;
  const voices = window.speechSynthesis.getVoices();
  const en = voices.find((v) => /^en/i.test(v.lang) && v.default) || voices.find((v) => /^en/i.test(v.lang));
  if (en) u.voice = en;
  window.speechSynthesis.speak(u);
  return true;
}

export const stopSpeaking = () => {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
};
