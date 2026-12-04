// One-file backup: everything Pawsense knows about your pets, in a plain JSON file you control.
export const BACKUP_VERSION = 1;
const PHOTO = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const str = (v, n) => String(v ?? '').slice(0, n);

export function buildBackup(S) {
  return {
    app: 'pawsense',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: S.settings,
    pets: S.pets,
    readings: S.readings,
    cards: S.cards,
    logs: S.logs,
  };
}

export function cleanPet(p) {
  if (!p || !p.id || !p.name || !['dog', 'cat'].includes(p.sp)) throw new Error('A pet in this file is not valid.');
  const answers = p.profile && Array.isArray(p.profile.answers) ? p.profile.answers.slice(0, 3).map((a) => (Number.isInteger(a) ? a : null)) : [null, null, null];
  const model = p.model || {};
  return {
    id: str(p.id, 40),
    name: str(p.name, 24),
    sp: p.sp,
    voice: str(p.voice || 'auto', 12),
    photo: typeof p.photo === 'string' && PHOTO.test(p.photo) ? p.photo : null,
    profile: { answers },
    model: { bias: model.bias || {}, assoc: model.assoc || {}, samples: Array.isArray(model.samples) ? model.samples.slice(-60) : [] },
    createdAt: Number(p.createdAt) || Date.now(),
  };
}

export function validateBackup(j) {
  if (!j || typeof j !== 'object' || j.app !== 'pawsense') throw new Error('This is not a Pawsense backup file.');
  if (typeof j.version !== 'number' || j.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of Pawsense.');
  for (const k of ['pets', 'readings', 'cards', 'logs']) if (!Array.isArray(j[k])) throw new Error(`The backup is missing "${k}".`);
  return {
    settings: j.settings && typeof j.settings === 'object' ? j.settings : {},
    pets: j.pets.map(cleanPet),
    readings: j.readings.filter((r) => r && r.id && r.petId && r.result && r.result.mood),
    cards: j.cards.filter((c) => c && c.id && c.petId && c.embedding && Array.isArray(c.embedding.b)),
    logs: j.logs.filter((l) => l && l.id && l.petId && l.t && l.ts),
  };
}

const union = (a, b) => {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) if (!m.has(x.id)) m.set(x.id, x);
  return [...m.values()];
};

export function applyBackup(S, clean, mode) {
  if (mode === 'replace') {
    return { settings: { ...S.settings, ...clean.settings }, pets: clean.pets, readings: clean.readings, cards: clean.cards, logs: clean.logs };
  }
  return {
    settings: S.settings,
    pets: union(S.pets, clean.pets),
    readings: union(S.readings, clean.readings),
    cards: union(S.cards, clean.cards),
    logs: union(S.logs, clean.logs),
  };
}

export const backupFileName = () => `pawsense-backup-${new Date().toISOString().slice(0, 10)}.json`;
