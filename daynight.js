// This file runs the clock, and makes the city dark at night.
//
// How the dark works: we paint a second, hidden picture of how much light there is everywhere.
// It starts as the colour of the sky (white by day, dark blue at night). Then every lamp, fire and explosion
// adds its own light. Last, we multiply the city by that picture, so places with no light turn dark.

// ---------- Settings: change these numbers and see what happens! ----------

const DAY_NIGHT = true;       // false turns off this whole file, so it's always day
const DAY_LENGTH = 24;        // how many real minutes a full day lasts (24 makes each hour last one minute)
const START_HOUR = 8;         // what time a new game starts (8 is 8 am, and 20 is 8 pm)
const SKIP_HOURS = 3;         // how many hours the N key skips
const DAWN_CROWD = 0.4;       // how busy the streets are at dawn (0.4 is 40% of the daytime traffic and pedestrians)
const DUSK_CROWD = 0.4;       // the same, for dusk
const NIGHT_CROWD = 0.2;      // the same, for night
const BEAM_LENGTH = 30;       // how far headlights reach, in metres
const LIGHT_DETAIL = 0.5;     // how sharp the light is (smaller is faster, but blurrier)

// The colour of the sky at different hours, as red, green and blue. In between, it changes slowly from one to the next.
const NIGHT_COLOR = [80, 94, 146]; // bigger numbers make the night brighter (255 is the most)
const SKY = [
  { hour: 0, color: NIGHT_COLOR },
  { hour: 5, color: NIGHT_COLOR },
  { hour: 6, color: [140, 118, 158] },
  { hour: 7, color: [240, 186, 182] },  // pink at dawn
  { hour: 8, color: [255, 255, 255] },
  { hour: 20, color: [255, 255, 255] },
  { hour: 21, color: [255, 192, 138] }, // orange at dusk
  { hour: 22, color: [158, 116, 146] },
  { hour: 23, color: NIGHT_COLOR },
  { hour: 24, color: NIGHT_COLOR },
];

// ---------- The clock ----------

let hour = START_HOUR; // the time of day, from 0 to 24 (13.5 is half past one in the afternoon)
const clockBox = document.getElementById("clock");
clockBox.hidden = !DAY_NIGHT;

// game.js calls this about 60 times a second.
function updateClock(time) {
  if (!DAY_NIGHT) return;
  hour = (hour + time * 24 / (DAY_LENGTH * 60)) % 24;

  // Show the time in steps of ten minutes, so the clock isn't always changing.
  const tens = Math.floor(hour * 6);
  const hours = Math.floor(tens / 6);
  const text = (isDaytime() ? "☀️ " : "🌙 ") + (hours % 12 || 12) + ":" + (tens % 6) + "0 " + (hours < 12 ? "am" : "pm");
  if (clockBox.textContent !== text) clockBox.textContent = text;
}

function isDaytime() {
  return hour >= 6.5 && hour < 21.5;
}

// How busy are the streets right now? 1 is a normal day. traffic.js and people.js use this to decide
// how many can arrive. Nobody vanishes when it gets late: the extra ones leave, and aren't replaced.
function crowdSize() {
  if (!DAY_NIGHT) return 1;
  if (isNight()) return NIGHT_CROWD;
  if (hour < 8) return DAWN_CROWD;
  if (hour < 20) return 1;
  return DUSK_CROWD;
}

function isNight() {
  return DAY_NIGHT && (hour < 5 || hour >= 23);
}

// The N key jumps ahead, so you don't have to wait for the night.
function skipHours() {
  if (DAY_NIGHT) hour = (hour + SKIP_HOURS) % 24;
}

function skyColor() {
  const next = SKY.findIndex((sky) => sky.hour > hour);
  const from = SKY[next - 1];
  const to = SKY[next];
  const share = (hour - from.hour) / (to.hour - from.hour); // 0 is the first colour and 1 is the next one
  return from.color.map((part, i) => part + (to.color[i] - part) * share);
}

// How dark is it? 0 is day and 1 is the middle of the night.
// The "** 1.5" keeps lamps faint at dusk, when the sky is still doing most of the work.
function darkness() {
  if (!DAY_NIGHT) return 0;
  const add = (color) => color[0] + color[1] + color[2];
  return ((765 - add(skyColor())) / (765 - add(NIGHT_COLOR))) ** 1.5; // 765 is pure white (255 three times)
}

// ---------- Pictures of light ----------

// Drawing soft light is slow, so we make each picture once and then copy it.
const lightPictures = {};

// A soft round glow, a headlight beam, or light from a window. The last two start at the left edge. The color is red, green and blue.
function lightPicture(shape, color) {
  const name = shape + color;
  if (lightPictures[name]) return lightPictures[name];
  const size = 128;
  const picture = document.createElement("canvas");
  picture.width = picture.height = size;
  const picturePen = picture.getContext("2d");
  const dots = picturePen.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const across = y / size - 0.5;
      let bright = glowAt(x / size - 0.5, across);
      if (shape === "beam") bright = beamAt(x / size, across);
      if (shape === "window") bright = windowAt(x / size, across);
      const i = (y * size + x) * 4;
      dots.data[i] = color[0];
      dots.data[i + 1] = color[1];
      dots.data[i + 2] = color[2];
      dots.data[i + 3] = bright * 255;
    }
  }
  picturePen.putImageData(dots, 0, 0);
  lightPictures[name] = picture;
  return picture;
}

function glowAt(x, y) {
  return Math.max(0, 1 - Math.hypot(x, y) * 2) ** 1.6;
}

function beamAt(x, y) {
  const far = Math.max(0, 1 - Math.hypot(x, y)) ** 1.2;          // fades with distance
  const side = Math.max(0, 1 - (Math.abs(y) / (0.02 + x * 0.42)) ** 2); // fades toward both sides
  return far * side;
}

function windowAt(x, y) {
  const side = Math.max(0, 1 - (Math.abs(y) / (0.16 + x * 0.34)) ** 2);
  return Math.max(0, 1 - x) ** 1.8 * side;
}

// ---------- Painting the light ----------

const lightMap = document.createElement("canvas");
const lightPen = lightMap.getContext("2d");

const WARM = [255, 236, 196];   // headlights
const WHITE = [255, 255, 255];
const FIRE = [255, 140, 50];
const RED = [255, 40, 30];
const BLUE = [50, 100, 255];
const LAMP_LIGHT = { red: RED, yellow: [255, 200, 40], green: [50, 230, 110] };

// Add a round glow. Strength goes from 0 to 1.
function addGlow(x, y, reach, color, strength) {
  lightPen.globalAlpha = Math.max(0, Math.min(1, strength));
  lightPen.drawImage(lightPicture("glow", color), x - reach, y - reach, reach * 2, reach * 2);
}

// Add a beam. Walls stop it (see "Walls that block light" below).
function addBeam(x, y, angle, reach, color, strength) {
  lightPen.save();
  const shape = beamShape(x, y, angle, reach);
  if (shape) {
    lightPen.beginPath();
    lightPen.moveTo(x, y);
    for (const point of shape) lightPen.lineTo(point.x, point.y);
    lightPen.closePath();
    lightPen.clip(); // from here on, we can only paint inside this shape
  }
  addPicture("beam", x, y, angle, reach, color, strength);
  lightPen.restore();
}

// Add a picture of light that starts at this spot and points this way.
function addPicture(shape, x, y, angle, reach, color, strength) {
  lightPen.save();
  lightPen.translate(x, y);
  lightPen.rotate(angle);
  lightPen.globalAlpha = Math.max(0, Math.min(1, strength));
  lightPen.drawImage(lightPicture(shape, color), 0, -reach / 2, reach, reach);
  lightPen.restore();
}

// ---------- Walls that block light ----------

const BEAM_SIDE = 0.45; // how far a beam spreads to each side, as an angle (0.45 is about 26 degrees)
let lightBlockers = []; // the buildings that could block light right now

function findLightBlockers() {
  lightBlockers = near.buildings.filter(function (building) {
    const x = Math.max(building.left, Math.min(building.right, player.x)); // the closest part of it to you
    const y = Math.max(building.top, Math.min(building.bottom, player.y));
    return distanceOffScreen(x, y) <= BEAM_LENGTH * 2;
  });
}

// What shape is left of a beam after the walls get in its way? The answer is null if nothing is in the way.
// We send out feelers from the lamp: a few spread out evenly, and some to each corner of every building nearby.
// Each one stops at the first wall it hits. Join up the ends and you have the shape.
function beamShape(x, y, angle, reach) {
  const walls = [];
  const turns = [];
  const ahead = { x: Math.cos(angle), y: Math.sin(angle) };
  for (const building of lightBlockers) {
    if (building.left > x + reach || building.right < x - reach || building.top > y + reach || building.bottom < y - reach) continue;
    const p = building.p;
    for (let i = 0; i < p.length; i += 2) {
      const next = (i + 2) % p.length;
      // Work out where both ends of the wall are, as seen from the lamp.
      const ax = p[i] - x;
      const ay = p[i + 1] - y;
      const bx = p[next] - x;
      const by = p[next + 1] - y;
      if (ax * ahead.x + ay * ahead.y < 0 && bx * ahead.x + by * ahead.y < 0) continue; // it's behind the lamp
      walls.push([ax, ay, bx - ax, by - ay]);
      const turn = Math.atan2(ahead.x * ay - ahead.y * ax, ahead.x * ax + ahead.y * ay); // how far to the side the corner is
      // One feeler just misses the corner on each side, so the edge of the shadow is sharp.
      if (Math.abs(turn) < BEAM_SIDE && Math.hypot(ax, ay) < reach) turns.push(turn - 0.001, turn + 0.001);
    }
  }
  if (walls.length === 0) return null;

  for (let i = 0; i <= 8; i++) turns.push(BEAM_SIDE * (i / 4 - 1));
  turns.sort((a, b) => a - b);
  return turns.map(function (turn) {
    const wayX = Math.cos(angle + turn);
    const wayY = Math.sin(angle + turn);
    let far = reach * 1.1;
    for (const [ax, ay, alongX, alongY] of walls) {
      // Where does the feeler cross this wall?
      const cross = wayX * alongY - wayY * alongX;
      if (cross === 0) continue; // they run side by side, so they never meet
      const distance = (ax * alongY - ay * alongX) / cross;
      const share = (ax * wayY - ay * wayX) / cross; // 0 is one end of the wall and 1 is the other
      if (distance >= 0 && distance < far && share >= 0 && share <= 1) far = distance;
    }
    return { x: x + wayX * far, y: y + wayY * far };
  });
}

// Paint the roofs with only the sky's light, which hides any street light that landed on them.
function darkenRoofs() {
  lightPen.globalCompositeOperation = "source-over";
  lightPen.globalAlpha = 1;
  lightPen.beginPath();
  for (const building of lightBlockers) {
    lightPen.moveTo(building.p[0], building.p[1]);
    for (let i = 2; i < building.p.length; i += 2) lightPen.lineTo(building.p[i], building.p[i + 1]);
    lightPen.closePath();
  }
  lightPen.fill();
  lightPen.globalCompositeOperation = "lighter";
}

// ---------- Painting the night ----------

// game.js calls this after the city is drawn, but before the names, so those stay easy to read.
function drawNight() {
  const dark = darkness();
  if (dark <= 0) return;

  const wide = Math.ceil(canvas.width * LIGHT_DETAIL);
  const high = Math.ceil(canvas.height * LIGHT_DETAIL);
  if (lightMap.width !== wide || lightMap.height !== high) {
    lightMap.width = wide;
    lightMap.height = high;
  }

  // Start with the light from the sky.
  lightPen.setTransform(1, 0, 0, 1, 0, 0);
  lightPen.globalCompositeOperation = "source-over";
  lightPen.globalAlpha = 1;
  lightPen.fillStyle = "rgb(" + skyColor().map(Math.round).join(",") + ")";
  lightPen.fillRect(0, 0, wide, high);

  // Use the same view as the city, and let lights add up where they overlap.
  const view = pen.getTransform();
  lightPen.setTransform(view.a * LIGHT_DETAIL, 0, 0, view.d * LIGHT_DETAIL, view.e * LIGHT_DETAIL, view.f * LIGHT_DETAIL);
  lightPen.globalCompositeOperation = "lighter";

  // First, the lights down on the street. Roofs are too high for these to reach.
  findLightBlockers();
  for (const vehicle of traffic) lightVehicle(vehicle, true, dark);
  for (const vehicle of responders) lightVehicle(vehicle, true, dark);
  for (const vehicle of parked) lightVehicle(vehicle, false, dark);
  if (player.onFoot || player.isBoat) {
    addGlow(player.x, player.y, 9, WHITE, 0.3 * dark); // just enough to find yourself
  } else if (splashTime <= 0) {
    lightVehicle(player, true, dark);
  }
  lightTrafficLights(dark);
  const windows = findLitWindows(); // citylights.js
  lightCity(windows, dark);
  darkenRoofs();

  // Then the lights that do reach the roofs.
  lightHelicopter(dark);
  for (const explosion of explosions) lightExplosion(explosion, dark);

  // Multiply the city by the light.
  pen.save();
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.globalCompositeOperation = "multiply";
  pen.drawImage(lightMap, 0, 0, canvas.width, canvas.height);
  pen.restore();

  drawCityLamps(windows, dark);
  drawFlashes(dark);
}

// Light from one vehicle. Parked vehicles have their headlights off, but they can still burn.
function lightVehicle(vehicle, isOn, dark) {
  if (distanceOffScreen(vehicle.x, vehicle.y) > BEAM_LENGTH) return;
  const hits = vehicle.hits || 0;
  const l = vehicle.length;
  const w = vehicle.width;
  const cos = Math.cos(vehicle.angle);
  const sin = Math.sin(vehicle.angle);
  // Turn a spot on the vehicle (forward, and to the right) into a spot on the map.
  const spotX = (forward, right) => vehicle.x + cos * forward - sin * right;
  const spotY = (forward, right) => vehicle.y + sin * forward + cos * right;

  if (vehicle.isWreck) {
    if (vehicle.smokeTime > 0) addGlow(vehicle.x, vehicle.y, 6, FIRE, 0.5 * dark); // it's still hot
    return;
  }

  if (isOn) {
    // Headlights break at the same number of hits as in damage.js: the left one first, then both.
    if (hits < ROUGH_HITS) addBeam(spotX(l / 2, -w * 0.32), spotY(l / 2, -w * 0.32), vehicle.angle - 0.03, BEAM_LENGTH, WARM, 0.7 * dark);
    if (hits < SMOKE_HITS) addBeam(spotX(l / 2, w * 0.32), spotY(l / 2, w * 0.32), vehicle.angle + 0.03, BEAM_LENGTH, WARM, 0.7 * dark);
    addGlow(vehicle.x, vehicle.y, l * 0.9, WHITE, 0.35 * dark); // so you can see the vehicle itself
    addGlow(spotX(-l / 2, 0), spotY(-l / 2, 0), vehicle.braking ? 6 : 3.5, RED, (vehicle.braking ? 0.9 : 0.5) * dark);
  }

  // A free taxi's sign.
  if (isTaxi(vehicle) && !vehicle.rider) addGlow(vehicle.x, vehicle.y, 3.5, LAMP_LIGHT.yellow, 0.7 * dark);

  // Red and blue light that sweeps around. It's the same test as in drawResponder.
  if (vehicle.type && (vehicle.fade !== undefined || vehicle.lightsOn)) {
    const turn = lightClock * 6; // lights.js
    vehicle.type.lights.forEach(function (light, i) {
      const color = { "#2a6bff": BLUE, "#ffffff": WHITE }[light] || RED;
      addBeam(vehicle.x, vehicle.y, turn + i * Math.PI, 24, color, 0.9 * dark);
      addGlow(spotX(l / 2 - 2, i === 0 ? -1 : 1), spotY(l / 2 - 2, i === 0 ? -1 : 1), 8, color, 0.45 * dark);
    });
  }

  if (hits >= FIRE_HITS) {
    // Two waves that don't match make a flicker that never looks the same.
    const flicker = 0.85 + 0.1 * Math.sin(lightClock * 11 + vehicle.x) + 0.05 * Math.sin(lightClock * 23);
    const x = spotX(l * 0.36, 0);
    const y = spotY(l * 0.36, 0);
    addGlow(x, y, (vehicle.fuse > 0 ? 24 : 16) * flicker, FIRE, 0.95 * dark);
    addGlow(x, y, 4, WHITE, 0.9 * dark); // the flames themselves are bright
  }
}

function lightTrafficLights(dark) {
  for (const line of visibleStopLines()) { // lights.js
    const color = lightColor(line);
    const right = lineEdges(line.road)[1] + 1.2;
    const x = line.p[0] - Math.sin(line.angle) * right;
    const y = line.p[1] + Math.cos(line.angle) * right;
    addGlow(x, y, 7, LAMP_LIGHT[color] || RED, 0.75 * dark);
  }
}

// The police helicopter's searchlight.
function lightHelicopter(dark) {
  if (helicopter === null || distanceOffScreen(helicopter.x, helicopter.y) > 60) return;
  addGlow(helicopter.x, helicopter.y, 7, WHITE, 0.3 * dark);
  if (helicopter.leaving) return;
  addGlow(helicopter.lightX, helicopter.lightY, 12, WHITE, dark);
  addGlow(helicopter.lightX, helicopter.lightY, 7, WHITE, 0.7 * dark);
}

// An explosion lights up everything around it, then fades with the fireball.
function lightExplosion(explosion, dark) {
  if (explosion.age < 0) return; // this fireball hasn't started yet
  const reach = explosion.size * BLAST_DISTANCE;
  if (distanceOffScreen(explosion.x, explosion.y) > reach * 5) return;
  const left = 1 - explosion.age / explosion.life; // 1 is new and 0 is gone
  addGlow(explosion.x, explosion.y, reach * 5, FIRE, left * dark);
  addGlow(explosion.x, explosion.y, reach * 2.5, WHITE, left * dark);
}

// A short white flash, brighter than daylight, when something blows up at night.
function drawFlashes(dark) {
  pen.save();
  pen.globalCompositeOperation = "lighter";
  for (const explosion of explosions) {
    const left = 1 - explosion.age / 0.4; // it's gone after 0.4 seconds
    if (explosion.age < 0 || left <= 0 || explosion.noRing) continue;
    const reach = explosion.size * BLAST_DISTANCE * 3;
    pen.globalAlpha = 0.6 * left * dark;
    pen.drawImage(lightPicture("glow", WARM), explosion.x - reach, explosion.y - reach, reach * 2, reach * 2);
  }
  pen.restore();
}
