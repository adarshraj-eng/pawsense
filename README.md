# Pawsense

A mobile-first web app that reads what a dog or cat might mean, from a short video or voice clip, a note from the owner, and what it has learned about that pet. Everything runs on the device: no accounts, no uploads, no API spend.

## Run it

```
npm start        # http://localhost:5173
npm test         # engine, backup and screen render checks (no dependencies)
```

Camera and microphone only work on `https://` or `localhost`. To try it on a phone you need to serve it over HTTPS (for example from free static hosting).

## How it works

- `js/audio.js` finds vocal events, estimates pitch, detects purring, and builds a sound fingerprint.
- `js/motion.js` measures activity, pacing and jumps from video by frame differencing.
- `js/engine.js` scores moods from sound, motion, body-language chips, the owner's note, time of day, the pet's profile and its history. It returns a confidence and the evidence. Feedback (spot on, close, not quite) shifts the pet's profile.
- `js/species.js` holds everything that changes with the species: moods, weights, chips, questions, voices, care routines. Species belongs to the pet profile, so a household can mix dogs and cats.
- `js/guard.js` checks that a clip is a pet and not a person (even one doing a dog or cat voice). Sound goes through YAMNet, video frames through COCO-SSD, both running on the device from `models/` with TensorFlow.js from `vendor/`. A clip that sounds mostly like speech, or shows a person and no pet, gets no reading; an "It really is my pet" button overrides it. If the models cannot load, the clip is let through.
- `js/voice.js` turns a reading into a line in a chosen personality and speaks it with the browser's built-in speech engine. A possible health concern always gets the plain voice.
- `js/db.js` is IndexedDB. `js/backup.js` exports and imports one JSON file with every pet.

## Honest limits

- It is a best guess with reasons, not a translator.
- Thresholds were tuned on synthetic audio only. They need real dog and cat recordings.
- Body language comes from tap chips. Automatic tail and ear detection is not built.
- Push notifications are not built (they need a small server). Reminders are in-app.
- The person check is tested on spoken audio, not yet on real barks, meows or video of people. A very good imitation can still get through, and an owner shouting over a dog can be stopped; the override button is for that.
- The first check downloads about 20 MB of models, then they are cached on the device.
- Not veterinary advice.

## Third-party models and libraries (all Apache-2.0)

YAMNet (Google, from TensorFlow Hub / Kaggle), COCO-SSD (`ssdlite_mobilenet_v2`, TensorFlow.js models), TensorFlow.js 4.22.0 and `@tensorflow-models/coco-ssd` 2.2.3.
