// Everything that changes with the species lives here: wording, moods, signal weights,
// body-language chips, questionnaire, voices and care routines. Add a species by adding an entry.

export const APP_NAME = 'Pawsense';

export const THEMES = {
  dog: { S: '#8FCBF0', S2: '#5BB5EA', SL: '#DCEFFB', dk: '#2F5F7F', rd: '#2B8BC9', cc: ['#CFC4FA', '#F2CBF1', '#B4DDF6'] },
  cat: { S: '#CFC4FA', S2: '#8E7FE0', SL: '#EAE5FD', dk: '#4B3F8F', rd: '#6F5FD0', cc: ['#B4DDF6', '#F2CBF1', '#FBD9B8'] },
};

// Phrases in the note that become signals. [signal, pattern, label shown as evidence]
export const CTX_PATTERNS = [
  ['c_door', /door|bell|knock|visitor|guest|stranger|delivery|someone/, 'someone at the door'],
  ['c_arrive', /\bcar\b|arriv|came home|got home|coming home|garage|returned|driveway/, 'someone arriving'],
  ['c_food', /food|dinner|breakfast|lunch|bowl|hungry|feed|meal|kibble|treat|snack/, 'food or treats'],
  ['c_walk', /walk|leash|lead\b|harness|\bpark\b|outside/, 'a walk or the outdoors'],
  ['c_play', /\btoy|\bball\b|play|fetch|chase|laser|wand|string/, 'play'],
  ['c_alone', /alone|left\b|leaving|\bleave\b|\bgone\b|away|\bwork\b|crate|separat/, 'being left alone'],
  ['c_night', /night|midnight|bedtime|asleep|\b[1-4] ?am\b/, 'night time'],
  ['c_fear', /thunder|storm|firework|vacuum|scared|afraid|\bvet\b|groomer|carrier|\bbath\b|\bloud\b/, 'something scary'],
  ['c_attention', /\bpet\b|petting|cuddle|\blap\b|scratch|attention|sofa|couch/, 'wanting attention'],
  ['c_health', /limp|yelp|cried|hurt|pain|injur|vomit|not eating|won'?t eat|lethargic|bloat|swollen|strain|litter|blood|hiding/, 'a possible health sign'],
];

export const HEALTH = {
  watch: /limp|yelp|cried|hurt|pain|injur|vomit|not eating|won'?t eat|lethargic|hiding|litter|blood/,
  urgent: {
    dog: /bloat|swollen (belly|stomach)|collaps|seizure|poison|chok|can'?t breathe|won'?t get up|unresponsive|blood/,
    cat: /strain|can'?t pee|no urine|blood|collaps|seizure|poison|chok|can'?t breathe|unresponsive/,
  },
  disclaimer: 'Pawsense is for behaviour insight and entertainment. It is not veterinary advice.',
};

const dogChips = [
  { id: 'tail', label: 'Tail', opts: [['tail_wag', 'Wagging'], ['tail_relaxed', 'Relaxed'], ['tail_stiff', 'Stiff and high'], ['tail_tuck', 'Tucked']] },
  { id: 'ears', label: 'Ears', opts: [['ears_up', 'Up'], ['ears_relaxed', 'Relaxed'], ['ears_back', 'Back']] },
  { id: 'posture', label: 'Posture', opts: [['play_bow', 'Play bow'], ['crouch', 'Crouched'], ['lying', 'Lying down'], ['hackles', 'Raised hackles']] },
];
const catChips = [
  { id: 'tail', label: 'Tail', opts: [['ctail_up', 'Held high'], ['ctail_twitch', 'Twitching'], ['ctail_puff', 'Puffed up'], ['ctail_low', 'Low or tucked']] },
  { id: 'ears', label: 'Ears', opts: [['cears_fwd', 'Forward'], ['cears_relaxed', 'Relaxed'], ['cears_flat', 'Flat or sideways']] },
  { id: 'eyes', label: 'Eyes', opts: [['slow_blink', 'Slow blinks'], ['dilated', 'Wide pupils'], ['half_closed', 'Half closed']] },
  { id: 'posture', label: 'Posture', opts: [['loaf', 'Loafing'], ['arched', 'Arched back'], ['kneading', 'Kneading'], ['rubbing', 'Rubbing on you']] },
];

export const SPECIES = {
  dog: {
    id: 'dog', label: 'Dog', noun: 'dog', plural: 'dogs',
    sound: { dict: 'Bark dictionary', card: 'bark', blurb: 'Barks and whines' },
    pitch: { hi: 500, lo: 250 },
    chips: dogChips,
    questions: [
      { q: 'How energetic?', opts: [{ l: 'Chill', prior: { content: 0.5 } }, { l: 'Playful', prior: { play: 0.4 } }, { l: 'Zoomie machine', prior: { play: 0.5, anticipation: 0.4 } }] },
      { q: 'Home alone?', opts: [{ l: 'Relaxed', prior: {} }, { l: 'Whiny', prior: { lonely: 0.6 } }, { l: 'Destroys things', prior: { lonely: 0.8 } }] },
      { q: 'New people?', opts: [{ l: 'Loves them', prior: { anticipation: 0.3 } }, { l: 'Shy', prior: { fear: 0.4 } }, { l: 'Barks a lot', prior: { alert: 0.6 } }] },
    ],
    moods: {
      anticipation: { name: 'Excited anticipation', says: 'Someone is here, and I think it is you.', meaning: '{name} is probably excited about something good that is about to happen, like your arrival, a walk or food.', care: 'Greet them calmly, then channel the energy into a walk or a game.',
        w: { s_few: 0.5, s_many: 0.8, s_rapid: 0.8, s_high: 0.8, s_short: 0.5, m_high: 1, m_pace: 1.2, m_jump: 1, tail_wag: 1.5, ears_up: 1, play_bow: 0.4, c_arrive: 3, c_door: 1, c_walk: 2, c_food: 1, t_evening: 0.5 } },
      alert: { name: 'Alert and guarding', says: 'I heard something out there. I am on duty.', meaning: '{name} noticed something and is alerting you. This is usually territorial or protective barking.', care: 'Acknowledge it, check what is there, then calmly show it is fine.',
        w: { s_many: 0.8, s_loud: 1, s_low: 0.8, s_noisy: 0.8, s_rapid: 0.4, tail_stiff: 2, ears_up: 1.2, hackles: 2, c_door: 3, c_arrive: -0.5, m_low: 0.3 } },
      play: { name: 'Wants to play', says: 'Throw the thing. Throw it now.', meaning: '{name} is inviting you to play. Short, bouncy sounds and a loose body usually mean fun.', care: 'A short game of fetch or tug will likely help.',
        w: { s_short: 0.8, s_few: 0.5, s_high: 0.8, play_bow: 3, tail_wag: 1.2, m_high: 1.2, m_jump: 1, c_play: 3 } },
      hungry: { name: 'Hungry or hoping for a treat', says: 'I have been thinking about food for a very long time.', meaning: '{name} is probably asking for food or a treat, especially around mealtimes.', care: 'Check the feeding schedule before giving extra food.',
        w: { s_few: 0.4, s_tonal: 0.4, c_food: 3, t_evening: 0.5, t_morning: 0.5, m_pace: 0.5 } },
      lonely: { name: 'Lonely or anxious', says: 'Please come back. I do not like it when you are gone.', meaning: '{name} may be unhappy being alone. Long, tonal whining is a common sign of separation stress.', care: 'Short check-ins, a puzzle toy and a calm goodbye routine can help.',
        w: { s_long: 1.5, s_tonal: 1.5, s_high: 0.8, s_many: 0.3, s_soft: 0.3, tail_tuck: 1.2, c_alone: 3, m_pace: 0.8, t_night: 0.5 } },
      attention: { name: 'Wants attention', says: 'Look at me. No, really look at me.', meaning: '{name} is asking for your attention or some contact.', care: 'A few minutes of one-to-one time often settles this.',
        w: { s_few: 0.7, s_one: 0.6, s_loud: 0.4, tail_wag: 0.8, c_attention: 3, m_low: 0.5 } },
      fear: { name: 'Scared or stressed', says: 'I do not like this. Please make it stop.', meaning: '{name} seems uneasy. A tucked tail, flattened ears or a crouch point to fear or stress.', care: 'Move them somewhere quiet and stay calm. Do not force them toward the trigger.',
        w: { s_high: 0.8, s_tonal: 0.8, s_long: 0.5, tail_tuck: 2.5, ears_back: 2, crouch: 2, c_fear: 3 } },
      content: { name: 'Calm and content', says: 'Everything is exactly as it should be.', meaning: '{name} seems relaxed. Quiet, a loose body and soft posture suggest contentment.', care: 'Nothing to fix. Enjoy it.',
        w: { s_none: 3, s_soft: 1, m_low: 1.5, tail_relaxed: 2, ears_relaxed: 1.5, lying: 2 } },
      pain: { name: 'Possible discomfort', health: true, says: 'Something does not feel right.', meaning: 'A sharp, high yelp, or signs like limping, can mean {name} is in discomfort.', care: 'Check gently for injury and contact a vet if it repeats.',
        w: { s_yelp: 3, c_health: 3, s_long: 0.5, tail_tuck: 0.6, crouch: 0.8, s_loud: 0.3 } },
    },
    haiku: {
      anticipation: ['Tyres on the gravel', 'My whole body is a tail', 'Is it you? It is you.'],
      alert: ['Something moves outside', 'I stand guard at the window', 'Nothing gets past me'],
      play: ['The ball is just there', 'My legs cannot hold still now', 'Throw it, throw it, throw'],
      hungry: ['Bowl and I are friends', 'The clock says it must be time', 'Dinner, gentle one'],
      lonely: ['The door stays closed now', 'I count the minutes by sound', 'Come home, come home soon'],
      attention: ['One look is not much', 'I place my chin on your knee', 'Look at me, please look'],
      fear: ['The sky growls again', 'I fold myself small and still', 'Stay close, hold me close'],
      content: ['Sun on the old rug', 'A sigh as long as the day', 'Nothing left to want'],
      pain: ['Something is not right', 'I cannot tell you in words', 'Please help me, please'],
    },
    care: [
      { t: 'walk', label: 'Walk', icon: 'compass', every: 2 },
      { t: 'treat', label: 'Treat', icon: 'heart', every: 4 },
      { t: 'play', label: 'Play', icon: 'zap', every: 2 },
      { t: 'together', label: 'Time together', icon: 'smile', every: 1 },
    ],
  },

  cat: {
    id: 'cat', label: 'Cat', noun: 'cat', plural: 'cats',
    sound: { dict: 'Meow dictionary', card: 'meow', blurb: 'Meows and purrs' },
    pitch: { hi: 700, lo: 350 },
    chips: catChips,
    questions: [
      { q: 'How talkative?', opts: [{ l: 'Quiet', prior: {} }, { l: 'Chatty', prior: { attention: 0.3 } }, { l: 'Opera singer', prior: { attention: 0.4, food: 0.3 } }] },
      { q: 'Indoor or outdoor?', opts: [{ l: 'Indoor', prior: {} }, { l: 'Outdoor', prior: { out: 0.5 } }, { l: 'Both', prior: { out: 0.3 } }] },
      { q: 'New people?', opts: [{ l: 'Hides', prior: { stress: 0.5 } }, { l: 'Curious', prior: { alert: 0.3 } }, { l: 'Demands pets', prior: { attention: 0.5 } }] },
    ],
    moods: {
      food: { name: 'Asking for food', says: 'The bowl is empty. This is an emergency.', meaning: '{name} is most likely asking for food. Rising meows near mealtimes are a classic dinner call.', care: 'Check the feeding schedule and the water bowl.',
        w: { s_many: 0.8, s_long: 0.8, s_tonal: 1, s_high: 0.4, c_food: 3.2, t_morning: 0.8, t_evening: 0.8, ctail_up: 1, rubbing: 1, m_pace: 0.8 } },
      attention: { name: 'Wants attention', says: 'Pet me. Not like that. Like this.', meaning: '{name} is asking for contact or company.', care: 'A few minutes of petting or talking usually does it.',
        w: { s_few: 1, s_one: 0.6, s_tonal: 0.7, ctail_up: 1.2, rubbing: 1.5, slow_blink: 0.8, kneading: 0.6, c_attention: 3, m_low: 0.4 } },
      play: { name: 'Wants to play', says: 'Something moved. I must hunt it.', meaning: '{name} is in hunting mode. A twitching tail and wide pupils often mean they want to play.', care: 'A wand toy session is ideal. Let them catch it at the end.',
        w: { s_short: 1, s_few: 0.5, ctail_twitch: 1.5, dilated: 1.5, m_high: 1.5, m_jump: 1.5, c_play: 3.2, cears_fwd: 0.8 } },
      out: { name: 'Wants to go out or in', says: 'That door is in my way. Open it.', meaning: '{name} seems to want access somewhere, like outdoors, another room or a window.', care: 'Check the door or window and whether the litter box is clean.',
        w: { s_long: 1.2, s_many: 0.7, m_pace: 1.2, c_door: 3, c_walk: 1.5 } },
      stress: { name: 'Stressed or unsettled', says: 'Something is different and I do not like it.', meaning: '{name} seems uneasy. Flat ears, a puffed tail or an arched back signal fear or stress.', care: 'Give them a quiet hiding spot and remove the trigger if you can.',
        w: { s_low: 0.7, s_noisy: 0.8, ctail_puff: 2.5, ctail_low: 1.5, cears_flat: 2.5, dilated: 1.2, arched: 2, c_fear: 3 } },
      content: { name: 'Content and relaxed', says: 'This is the good spot. Do not move.', meaning: '{name} seems relaxed. Purring, slow blinks and a loaf pose all point to contentment.', care: 'Nothing to fix. Slow blink back.',
        w: { s_purr: 3.5, s_none: 1.2, slow_blink: 2, kneading: 1.5, loaf: 2, m_low: 1.5, cears_relaxed: 1.5, s_soft: 0.8 } },
      alert: { name: 'Curious or alert', says: 'I saw something. I am investigating.', meaning: '{name} noticed something and is paying close attention.', care: 'Let them look. A window perch is great enrichment.',
        w: { s_few: 0.5, s_short: 0.5, cears_fwd: 1.5, dilated: 1, m_pace: 0.6, c_door: 1.5, m_mid: 0.5 } },
      lonely: { name: 'Restless or lonely', says: 'Why is everyone asleep? Let us talk.', meaning: '{name} may be restless or wanting company, which is common at night.', care: 'A play session before bed and a late meal can reduce night calling.',
        w: { s_long: 1.5, s_many: 1, s_tonal: 1.2, t_night: 2, c_night: 2.5, c_alone: 2.5, m_pace: 0.8 } },
      pain: { name: 'Possible discomfort', health: true, says: 'Something does not feel right.', meaning: 'Cats hide pain well. A sharp cry, hiding or litter box changes can point to discomfort.', care: 'Watch closely and contact a vet if it continues.',
        w: { s_yelp: 3, c_health: 3.5, s_low: 0.3, s_long: 0.8, ctail_low: 0.5, loaf: 0.4 } },
    },
    haiku: {
      food: ['Empty bowl, gold light', 'My voice rises like the tide', 'Feed me, gentle one'],
      attention: ['Soft paws on your arm', 'I choose you and no other', 'Pet me, but gently'],
      play: ['A shadow moved fast', 'The hunter wakes in my chest', 'Tail twitching, I wait'],
      out: ['The door is a wall', 'Beyond it, the whole bright world', 'Open, please, open'],
      stress: ['The house sounds different', 'I fold into the quiet', 'Let me hide a while'],
      content: ['Warm patch on the bed', 'The slow hum of my own heart', 'Do not move, I stay'],
      alert: ['A bird on the sill', 'My eyes become two dark moons', 'I watch, I wait, I know'],
      lonely: ['Midnight, all asleep', 'My voice walks the empty hall', 'Is anyone there?'],
      pain: ['Quiet in the dark', 'I hide what hurts, as cats do', 'Please look closer, friend'],
    },
    care: [
      { t: 'play', label: 'Play session', icon: 'zap', every: 2 },
      { t: 'treat', label: 'Treat', icon: 'heart', every: 4 },
      { t: 'groom', label: 'Brush', icon: 'star', every: 5 },
      { t: 'together', label: 'Time together', icon: 'smile', every: 1 },
    ],
  },
};

export const PERSONAS = [
  { id: 'auto', icon: 'sparkles', name: 'Auto pick', tag: 'Chooses by mood', pitch: 1, rate: 1 },
  { id: 'paw', icon: 'book', name: 'Pawfessor', tag: 'Calm and factual', pitch: 1, rate: 1 },
  { id: 'zoom', icon: 'zap', name: 'Zoomies', tag: 'Hyper and happy', pitch: 1.35, rate: 1.15 },
  { id: 'drama', icon: 'star', name: { dog: 'Drama pup', cat: 'Drama queen' }, tag: 'Soap-opera energy', pitch: 1.1, rate: 0.85 },
  { id: 'sir', icon: 'crown', name: { dog: 'Sir Barkington', cat: 'Lord Purrington' }, tag: 'Posh butler', pitch: 0.8, rate: 0.9 },
  { id: 'det', icon: 'search', name: { dog: 'Detective Snout', cat: 'Detective Whisker' }, tag: 'Noir narrator', pitch: 0.7, rate: 0.9 },
  { id: 'grump', only: 'dog', icon: 'frown', name: 'Grandpa Growl', tag: 'Grumpy old-timer', pitch: 0.6, rate: 0.85 },
  { id: 'maj', only: 'cat', icon: 'diamond', name: 'Her Majesty', tag: 'Royal and unimpressed', pitch: 1, rate: 0.8 },
  { id: 'poet', icon: 'feather', name: 'Poet paws', tag: 'Haiku mood', pitch: 1, rate: 0.75 },
];

export const personasFor = (sp) => PERSONAS.filter((p) => !p.only || p.only === sp);
export const personaName = (p, sp) => (typeof p.name === 'string' ? p.name : p.name[sp]);
export const findPersona = (id, sp) => personasFor(sp).find((p) => p.id === id) || PERSONAS[2];

export function chipLabel(sp, id) {
  for (const g of SPECIES[sp].chips) for (const [cid, l] of g.opts) if (cid === id) return g.label.toLowerCase() + ': ' + l.toLowerCase();
  return id;
}
