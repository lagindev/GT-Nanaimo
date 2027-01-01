// This file makes the sounds for the game. There are no audio files: the browser
// creates every sound from simple waves and "noise" (a hiss, like radio static).

// ---------- Settings: change these numbers and see what happens! ----------

const VOLUME = 0.5;           // 0 is silent and 1 is loudest
const ENGINE_PITCH = 35;      // a lower number makes a deeper engine
const GEARS = 5;
const HONK_VOLUME = 0.25;
const SIREN_VOLUME = 0.18;
const SHUT_OFF_TIME = 1.5;    // seconds of sitting still before the engine turns off
const STARTER_TIME = 0.6;     // how long the "ruh-ruh-ruh" lasts, in seconds

// ---------- Setup ----------

let audio = null;             // stays empty until the player presses a key
let muted = false;
let mainVolume;
let noise;
let engineLoop;
let engineFilter;
let engineVolume;
let screechVolume;
let roadVolume;
let sirenWave;
let sirenVolume;
let chopperVolume;
let rattleLoop;
let rattleVolume;
let misfireEnd = 0;           // when the engine's current hiccup is over
let engineRunning = false;
let lastBusyTime = 0;         // the last time the car was moving or the gas was pressed
let engineStartTime = 0;      // when the engine takes over from the starter

// Browsers don't allow sound until the player does something,
// so game.js calls this when a key is pressed.
function startSound() {
  if (audio) return;
  audio = new AudioContext();

  // Every sound goes through this volume control on its way to the speakers.
  mainVolume = audio.createGain();
  mainVolume.gain.value = muted ? 0 : VOLUME;
  mainVolume.connect(audio.destination);

  // Make two seconds of noise. We use it for tires, crashes and splashes.
  noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.random() * 2 - 1;
  }

  // The engine is a recording we make ourselves, played in a loop.
  // The filter removes the harsh, buzzy part of the sound.
  engineVolume = audio.createGain();
  engineVolume.gain.value = 0;
  engineFilter = audio.createBiquadFilter();
  engineFilter.type = "lowpass";
  engineFilter.Q.value = 0.5;
  engineFilter.connect(engineVolume);
  engineVolume.connect(mainVolume);
  engineLoop = audio.createBufferSource();
  engineLoop.buffer = makeEngineRecording();
  engineLoop.loop = true;
  engineLoop.connect(engineFilter);
  engineLoop.start();

  // Loose metal rattling around, for a damaged engine. It's silent until then.
  rattleVolume = audio.createGain();
  rattleVolume.gain.value = 0;
  rattleVolume.connect(mainVolume);
  rattleLoop = audio.createBufferSource();
  rattleLoop.buffer = makeRattleRecording();
  rattleLoop.loop = true;
  rattleLoop.connect(rattleVolume);
  rattleLoop.start();

  // A low rumble from the road that gets louder as you go faster.
  roadVolume = audio.createGain();
  roadVolume.gain.value = 0;
  const road = audio.createBufferSource();
  road.buffer = noise;
  road.loop = true;
  const roadFilter = audio.createBiquadFilter();
  roadFilter.type = "lowpass";
  roadFilter.frequency.value = 350;
  road.connect(roadFilter);
  roadFilter.connect(roadVolume);
  roadVolume.connect(mainVolume);
  road.start();

  // The siren is silent until a first responder comes along.
  sirenVolume = audio.createGain();
  sirenVolume.gain.value = 0;
  sirenWave = audio.createOscillator();
  sirenWave.type = "sawtooth";
  const sirenFilter = audio.createBiquadFilter();
  sirenFilter.type = "lowpass";
  sirenFilter.frequency.value = 900; // a lower number makes the siren softer
  sirenWave.connect(sirenFilter);
  sirenFilter.connect(sirenVolume);
  sirenVolume.connect(mainVolume);
  sirenWave.start();

  // The helicopter is a low rush of air that gets loud and quiet 11 times a second: whop-whop-whop.
  chopperVolume = audio.createGain();
  chopperVolume.gain.value = 0;
  const air = audio.createBufferSource();
  air.buffer = noise;
  air.loop = true;
  const airFilter = audio.createBiquadFilter();
  airFilter.type = "lowpass";
  airFilter.frequency.value = 260;
  const chop = audio.createGain();
  chop.gain.value = 0.5;
  const blades = audio.createOscillator();
  blades.frequency.value = 11;
  const bladeStrength = audio.createGain();
  bladeStrength.gain.value = 0.5;
  blades.connect(bladeStrength);
  bladeStrength.connect(chop.gain); // this turns the volume up and down
  air.connect(airFilter);
  airFilter.connect(chop);
  chop.connect(chopperVolume);
  chopperVolume.connect(mainVolume);
  air.start();
  blades.start();

  // The tire screech is always playing, but it's silent until the car skids.
  screechVolume = audio.createGain();
  screechVolume.gain.value = 0;
  const screech = audio.createBufferSource();
  screech.buffer = noise;
  screech.loop = true;
  const screechFilter = audio.createBiquadFilter();
  screechFilter.type = "bandpass";
  screechFilter.frequency.value = 1900;
  screechFilter.Q.value = 9;
  screech.connect(screechFilter);
  screechFilter.connect(screechVolume);
  screechVolume.connect(mainVolume);
  screech.start();
}

// An engine makes its sound from many small explosions, one after another.
// Each of the 8 cylinders is a little different, which gives the engine its rumble.
const POPS_PER_SECOND = 50;

function makeEngineRecording() {
  const rate = audio.sampleRate;
  const pops = 64;
  const length = Math.round((pops / POPS_PER_SECOND) * rate);
  const recording = audio.createBuffer(1, length, rate);
  const samples = recording.getChannelData(0);
  const strength = [1, 0.8, 0.94, 0.72, 0.98, 0.84, 0.76, 0.9];
  const delay = [0, 0.05, -0.03, 0.06, 0.01, -0.05, 0.04, -0.02];

  for (let pop = 0; pop < pops; pop++) {
    const cylinder = pop % 8;
    const wobble = (Math.random() - 0.5) * 0.03;
    const start = Math.round(((pop + delay[cylinder] + wobble) / POPS_PER_SECOND) * rate);
    const loudness = strength[cylinder] * (0.9 + Math.random() * 0.1);

    // Each pop is a deep thump, a higher knock and a puff of exhaust, all fading fast.
    for (let i = 0; i < rate * 0.06; i++) {
      const t = i / rate;
      const thump = Math.sin(2 * Math.PI * 85 * t) * Math.exp(-t * 70);
      const knock = Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 110) * 0.5;
      const puff = (Math.random() * 2 - 1) * Math.exp(-t * 120) * 0.3;
      // Sounds that run past the end continue at the beginning, so the loop has no gap.
      const place = (start + i + length) % length;
      samples[place] += (thump + knock + puff) * loudness;
    }
  }

  // Keep the recording within the loudest level allowed, which is 1.
  let loudest = 0;
  for (const sample of samples) loudest = Math.max(loudest, Math.abs(sample));
  for (let i = 0; i < length; i++) samples[i] /= loudest;
  return recording;
}

// Lots of little metal ticks at uneven times.
function makeRattleRecording() {
  const rate = audio.sampleRate;
  const length = rate * 2;
  const recording = audio.createBuffer(1, length, rate);
  const samples = recording.getChannelData(0);
  for (let tick = 0; tick < 44; tick++) {
    const start = Math.floor(((tick + Math.random() * 0.8) / 44) * length);
    const pitch = 900 + Math.random() * 900;
    const loudness = 0.3 + Math.random() * 0.6;
    for (let i = 0; i < rate * 0.03; i++) {
      const t = i / rate;
      samples[(start + i) % length] += Math.sin(2 * Math.PI * pitch * t) * Math.exp(-t * 160) * loudness;
    }
  }
  return recording;
}

// ---------- Sounds that change while you drive ----------

// Change a setting smoothly, because sudden jumps make a clicking sound.
function glide(setting, value) {
  setting.setTargetAtTime(value, audio.currentTime, 0.05);
}

// game.js calls this about 60 times a second.
// "roughness" is how damaged the engine is: 0 is perfect and 1 is terrible.
function updateSound(speed, gasPressed, skidding, engineOn, roughness = 0) {
  if (!audio) return;
  const now = audio.currentTime;

  // Turn the engine off after sitting still for a while, or after a splash.
  if (speed !== 0 || gasPressed) lastBusyTime = now;
  if (!engineOn || now - lastBusyTime > SHUT_OFF_TIME) {
    engineRunning = false;
  }

  // Start it again when the player presses the gas.
  if (engineOn && gasPressed && !engineRunning) {
    engineRunning = true;
    engineStartTime = now + STARTER_TIME;
    playStarter();
  }
  const engineHeard = engineRunning && now >= engineStartTime;

  // Each gear covers part of the speed range. The engine's pitch climbs
  // through a gear, then drops when the car changes to the next one.
  const gearSize = TOP_SPEED / GEARS;
  const gear = Math.min(Math.floor(Math.abs(speed) / gearSize), GEARS - 1);
  const effort = Math.abs(speed) / gearSize - gear; // 0 to 1 within the gear
  let pitch = ENGINE_PITCH * (1 + effort * 1.2 + gear * 0.25);

  // Rev up for a moment when the engine first catches.
  if (now < engineStartTime + 0.3) pitch = pitch * 1.6;

  // A damaged engine wobbles, and skips a beat now and then. A bad one bangs, too.
  let strength = 1;
  if (roughness > 0) {
    pitch = pitch * (1 + roughness * 0.07 * (Math.sin(now * 11) + Math.sin(now * 17.3)));
    if (engineHeard && now > misfireEnd + 0.12 && Math.random() < roughness * 0.07) {
      misfireEnd = now + 0.06 + Math.random() * 0.1;
      if (roughness > 0.6 && gasPressed && Math.random() < 0.12) playBurst("lowpass", 700, 60, 0.9, 0.16);
    }
    if (now < misfireEnd) {
      strength = 0.25;
      pitch = pitch * 0.8;
    }
  }
  glide(rattleVolume.gain, engineHeard ? roughness * 0.22 : 0);
  glide(rattleLoop.playbackRate, 0.8 + effort * 0.5);

  // Playing the recording faster makes the engine sound higher.
  glide(engineLoop.playbackRate, pitch / POPS_PER_SECOND);
  // The engine sounds more open when the gas is pressed, and softer when it isn't.
  glide(engineFilter.frequency, (gasPressed ? 650 : 350) + effort * 250 + roughness * 300);
  glide(engineVolume.gain, !engineHeard ? 0 : (gasPressed ? 0.75 : 0.45) * strength);
  glide(roadVolume.gain, Math.min(Math.abs(speed) / TOP_SPEED, 1) * 0.35);
  glide(screechVolume.gain, skidding ? 0.7 : 0);
}

// Each siren goes from a low note to a high note and back. "seconds" is how long that takes.
// Most slide smoothly, but one with "twoNotes" jumps between them: nee-naw, like in Europe.
const SIRENS = {
  police: { low: 420, high: 820, seconds: 0.8 },
  ambulance: { low: 435, high: 580, seconds: 1.4, twoNotes: true },
  fire: { low: 260, high: 520, seconds: 4.5 },
};

function updateSiren(name, loudness, pitchChange) {
  if (!audio) return;
  glide(sirenVolume.gain, loudness * SIREN_VOLUME);
  if (!name) return;
  const siren = SIRENS[name];
  // This wave goes smoothly up and down between 0 and 1.
  let wave = 0.5 - 0.5 * Math.cos((audio.currentTime / siren.seconds) * Math.PI * 2);
  if (siren.twoNotes) wave = Math.round(wave); // only ever 0 (low) or 1 (high)
  sirenWave.frequency.setTargetAtTime((siren.low + (siren.high - siren.low) * wave) * pitchChange, audio.currentTime, 0.02);
}

// swat.js calls this. The helicopter is silent when "loudness" is 0.
function updateChopper(loudness) {
  if (audio) glide(chopperVolume.gain, loudness);
}

// ---------- Sounds that play once ----------

// Play a short burst of noise that fades away. "wait" is how many seconds until it starts.
function playBurst(filterType, startPitch, endPitch, volume, seconds, wait = 0) {
  if (!audio) return;
  const now = audio.currentTime + wait;
  const burst = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const fade = audio.createGain();
  burst.buffer = noise;
  burst.loop = true; // so it can last longer than the recording
  filter.type = filterType;
  filter.frequency.setValueAtTime(startPitch, now);
  filter.frequency.exponentialRampToValueAtTime(endPitch, now + seconds);
  fade.gain.setValueAtTime(volume, now);
  fade.gain.exponentialRampToValueAtTime(0.001, now + seconds);
  burst.connect(filter);
  filter.connect(fade);
  fade.connect(mainVolume);
  burst.start(now);
  burst.stop(now + seconds);
}

// The "ruh-ruh-ruh" of a car starting: a buzz that gets loud and quiet four times.
function playStarter() {
  const now = audio.currentTime;
  const pulse = STARTER_TIME / 4;
  const motor = audio.createOscillator();
  const filter = audio.createBiquadFilter();
  const volume = audio.createGain();
  motor.type = "sawtooth";
  filter.type = "lowpass";
  filter.frequency.value = 1100;
  volume.gain.setValueAtTime(0, now);
  for (let i = 0; i < 4; i++) {
    const start = now + i * pulse;
    motor.frequency.setValueAtTime(85, start);
    motor.frequency.linearRampToValueAtTime(125, start + pulse);
    volume.gain.linearRampToValueAtTime(0.4, start + pulse * 0.4);
    volume.gain.linearRampToValueAtTime(0.05, start + pulse);
  }
  volume.gain.linearRampToValueAtTime(0, now + STARTER_TIME + 0.05);
  motor.connect(filter);
  filter.connect(volume);
  volume.connect(mainVolume);
  motor.start(now);
  motor.stop(now + STARTER_TIME + 0.05);
}

function playFootstep(running) {
  const pitch = 380 + Math.random() * 120; // so every step sounds a little different
  playBurst("lowpass", pitch, 90, running ? 0.45 : 0.28, 0.08);
}

// A cartoon "splat!"
function playSquish() {
  playBurst("lowpass", 900, 70, 1.4, 0.25);
  playBurst("bandpass", 500, 1600, 0.6, 0.18);
}

// A car door: a click, then a thump.
function playDoor() {
  playBurst("bandpass", 1500, 700, 0.35, 0.05);
  playBurst("lowpass", 260, 60, 0.9, 0.16);
}

// A faster crash is louder. Tiny bumps make no sound.
function playCrash(speed) {
  if (speed < 2) return;
  const loudness = Math.min(speed / 20, 1);
  playBurst("lowpass", 1200, 80, 0.3 + loudness * 1.2, 0.3 + loudness * 0.4);
}

// A sharp crack, a huge deep thump, echoes that roll away like thunder, then bits of metal landing.
// "isHuge" is for fuel tankers. It adds a deep roar that rumbles on for much longer.
function playExplosion(loudness, isHuge = false) {
  if (!audio) return;
  if (isHuge) {
    playBurst("lowpass", 1400, 60, 2 * loudness, 4);
    for (const [wait, pitch, volume] of [[0.6, 300, 2], [1.8, 240, 1.7], [3.2, 200, 1.4], [4.8, 160, 1]]) {
      playBurst("lowpass", pitch, 45, volume * loudness, 4, wait);
    }
  }
  playBurst("lowpass", 4500, 300, 0.9 * loudness, 0.4);
  playBurst("lowpass", 700, 90, 1.5 * loudness, 2);
  // Each echo is later, lower and quieter than the one before.
  for (const [wait, pitch, volume] of [[0.35, 420, 1.5], [0.9, 340, 1.3], [1.6, 280, 1.1], [2.4, 230, 0.9], [3.3, 190, 0.7]]) {
    playBurst("lowpass", pitch, 70, volume * loudness, 2.2, wait);
  }

  // The thump is one very low note that slides even lower.
  const now = audio.currentTime;
  const thump = audio.createOscillator();
  const fade = audio.createGain();
  thump.frequency.setValueAtTime(120, now);
  thump.frequency.exponentialRampToValueAtTime(38, now + 0.9);
  fade.gain.setValueAtTime(0.8 * loudness, now);
  fade.gain.exponentialRampToValueAtTime(0.001, now + 2);
  thump.connect(fade);
  fade.connect(mainVolume);
  thump.start(now);
  thump.stop(now + 2);

  for (let i = 0; i < 9; i++) {
    playNote("triangle", 500 + Math.random() * 1500, 0.7 + Math.random() * 1.8, 0.12, 0.12 * loudness);
  }
}

// Breaking glass: a quick smash, then lots of tiny pieces tinkling on the road.
function playGlass(loudness) {
  if (!audio || loudness <= 0) return;
  playBurst("highpass", 2500, 5000, 0.7 * loudness, 0.18);
  for (let i = 0; i < 16; i++) {
    const wait = 0.02 + Math.random() ** 2 * 0.7; // most pieces land early
    playNote("sine", 2600 + Math.random() * 4200, wait, 0.05 + Math.random() * 0.1, 0.16 * loudness);
  }
}

// The repair shop: an air wrench ("brrrp!") on even numbers, and two hammer clanks on odd ones.
function playFixing(number) {
  if (!audio) return;
  if (number % 2 === 0) {
    for (let i = 0; i < 9; i++) playNote("sawtooth", 190 + i * 9, i * 0.035, 0.04, 0.6);
  } else {
    for (const wait of [0, 0.22]) {
      playNote("triangle", 1250, wait, 0.12, 0.3);
      playNote("triangle", 2130, wait, 0.08, 0.18);
    }
  }
}

// A cheerful "ding-ding!" when the repair is finished.
function playAllDone() {
  playNote("sine", 880, 0, 0.35, 0.3);
  playNote("sine", 1320, 0.16, 0.6, 0.3);
}

// Play one note that fades away. "wait" is how many seconds until it starts.
function playNote(shape, pitch, wait, seconds, volume) {
  if (!audio) return;
  const start = audio.currentTime + wait;
  const note = audio.createOscillator();
  const fade = audio.createGain();
  note.type = shape;
  note.frequency.value = pitch;
  fade.gain.setValueAtTime(volume, start);
  fade.gain.exponentialRampToValueAtTime(0.001, start + seconds);
  note.connect(fade);
  fade.connect(mainVolume);
  note.start(start);
  note.stop(start + seconds);
}

// A horn is two notes played together. Trucks have a deeper horn than cars.
function playHonk(isTruck, loudness, pitchChange) {
  if (!audio || loudness <= 0) return;
  const start = audio.currentTime + 0.15; // just after the crash
  const end = start + (isTruck ? 0.7 : 0.4);
  const filter = audio.createBiquadFilter();
  const volume = audio.createGain();
  filter.type = "lowpass";
  filter.frequency.value = isTruck ? 900 : 1800;
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(HONK_VOLUME * loudness, start + 0.02);
  volume.gain.setValueAtTime(HONK_VOLUME * loudness, end - 0.06);
  volume.gain.linearRampToValueAtTime(0, end);
  filter.connect(volume);
  volume.connect(mainVolume);
  for (const note of isTruck ? [185, 233] : [415, 523]) {
    const horn = audio.createOscillator();
    horn.type = "sawtooth";
    horn.frequency.value = note * pitchChange;
    horn.connect(filter);
    horn.start(start);
    horn.stop(end);
  }
}

// Tires getting tangled in barbed wire (see barriers.js).
function playWire() {
  playBurst("bandpass", 4200, 2600, 0.35, 0.18);
  playBurst("bandpass", 3400, 1500, 0.3, 0.3, 0.12);
}

function playSplash() {
  playBurst("bandpass", 2500, 300, 1.5, 1.2);
}

// ---------- Mute, and pausing when the game is hidden ----------

function toggleMute() {
  muted = !muted;
  if (audio) glide(mainVolume.gain, muted ? 0 : VOLUME);
}

// Be quiet while the menu is open, or when the player switches to another tab.
let soundPaused = false;

function pauseSound(paused) {
  soundPaused = paused;
  updatePause();
}

function updatePause() {
  if (!audio) return;
  if (soundPaused || document.hidden) {
    audio.suspend();
  } else {
    audio.resume();
  }
}
document.addEventListener("visibilitychange", updatePause);
