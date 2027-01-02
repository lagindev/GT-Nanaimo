// This file runs vehicle damage. Every hard crash counts as a hit on both vehicles.
// More hits mean more dents, a rougher engine, smoke, fire and then... BOOM!

// ---------- Settings: change these numbers and see what happens! ----------

const MOST_HITS = 10;         // how many hits before a vehicle blows up
const OTHER_HITS = 2;         // each crash counts this many times for vehicles you're not driving
const FAST_CRASH = 15;         // above this speed it counts double for them (15 is 54 km/h)
const BLAST_HITS = 2;         // how many hits an explosion adds to your car, if you're close to it
const CHAIN_HITS = 4;         // the same, for vehicles you're not driving
const ROUGH_HITS = 4;         // glass breaks and the engine sounds rough from this many hits
const SMOKE_HITS = 7;         // it smokes from this many hits (and the repair arrow appears)
const FIRE_HITS = 9;          // it's on fire from this many hits
const HIT_SPEED = 4;          // crashes slower than this don't count (4 is about 14 km/h)
const HIT_WAIT = 1;           // seconds without a crash before the next one counts
const SAFE_FIRE_TIME = 5;     // seconds after catching fire when crashes can't blow it up (explosions still can)
const BLOW_UP_TIME = 3;       // how many seconds you have to get out
const OTHER_BLOW_UP_TIME = 1.5; // the same, for vehicles you're not driving
const BLAST_DISTANCE = 8;     // how far away you must be to survive, in metres
const CHAIN_DISTANCE = 20;    // how far an explosion reaches to damage other vehicles, in metres
const EXPLOSION_TIME = 2;     // how many seconds the fireball lasts
const RING_TIME = 0.6;        // how many seconds the shockwave ring takes to spread out
const SLOWEST_SHARE = 0.75;   // a burning car only reaches this much of its top speed
const INSTANT_SPEED = 27.78;  // crash this fast and a fuel tanker blows up right away (27.78 is 100 km/h)
const TANKER_TIME = 2.5;      // a burning tanker takes this many times longer to blow, so you can run
const SHAKE = 1.2;            // how much a tanker explosion shakes the screen, in metres (0 turns it off)
const COOKED_SCREEN_TIME = 4; // how long the "COOKED!" screen stays up

let cookedMessage = "";       // why you were cooked
let cookedTime = 0;           // counts down while the "COOKED!" screen is up
let puffs = [];               // puffs of smoke in the air
let explosions = [];
let nextPuffIn = 0;

// Is the "BUSTED!" or "COOKED!" screen up?
function isGameOver() {
  return bustedTime > 0 || cookedTime > 0;
}

// How many times bigger than normal is this vehicle's explosion? (The sizes are in trucks.js.)
function blastSize(vehicle) {
  return (vehicle.kind && vehicle.kind.blast) || 1;
}

// Fuel tankers blow up right away in a fast crash.
function isInstantBlast(vehicle, speed) {
  return blastSize(vehicle) > 1 && Math.abs(speed) >= INSTANT_SPEED;
}

// ---------- Counting hits ----------

// game.js calls this whenever the player crashes. "other" is the vehicle you hit, if there is one.
function damagePlayer(speed, other) {
  let isNewHit = !(player.hitWait > 0);
  player.hitWait = HIT_WAIT; // Scraping along a wall is only one hit.
  if (player.safeFire > 0) isNewHit = false; // It only just caught fire.
  if (isInstantBlast(player, speed)) isNewHit = true;
  if (!isNewHit || Math.abs(speed) < HIT_SPEED) return;

  addHits(player, 1, speed, other);
}

// Damage a vehicle that someone else is driving, or nobody is.
function damageOther(vehicle, speed, other) {
  let isNewHit = !(vehicle.hitWait > 0);
  vehicle.hitWait = HIT_WAIT;
  if (vehicle.safeFire > 0) isNewHit = false;
  if (isInstantBlast(vehicle, speed)) isNewHit = true;
  if (!isNewHit || Math.abs(speed) < HIT_SPEED) return;
  const hits = Math.abs(speed) > FAST_CRASH ? OTHER_HITS * 2 : OTHER_HITS;
  addHits(vehicle, isSwat(vehicle) ? Math.ceil(hits / SWAT_ARMOR) : hits, speed, other);
}

function addHits(vehicle, count, speed, other) {
  if (vehicle.isWreck || vehicle.isBoat) return; // Boats don't take damage.
  const isInstant = isInstantBlast(vehicle, speed);
  if (vehicle.fuse > 0) {
    if (isInstant) vehicle.fuse = 0.01; // It was already burning. Now it goes off!
    return;
  }
  if (isInstant) count = MOST_HITS;
  // Everything catches fire before it blows up, which gives the fire trucks a chance (see fires.js).
  // Only a tanker is strong enough to skip that. A car that's already burning blows up with one more hit.
  const isBurning = vehicle.hits >= FIRE_HITS;
  const most = isBurning || count >= MOST_HITS ? MOST_HITS : FIRE_HITS;
  vehicle.hits = Math.min(most, (vehicle.hits || 0) + count);
  if (!isBurning && vehicle.hits === FIRE_HITS) vehicle.safeFire = SAFE_FIRE_TIME;
  addDent(vehicle, speed, other);
  if (vehicle.hits >= ROUGH_HITS) playGlass(loudnessAt(vehicle));
  if (vehicle.hits >= MOST_HITS) {
    vehicle.fuse = vehicle === player ? BLOW_UP_TIME : OTHER_BLOW_UP_TIME;
    if (blastSize(vehicle) > 1) vehicle.fuse *= TANKER_TIME;
    if (isInstant) vehicle.fuse = 0.01; // updateDamage blows it up a moment from now
    if (vehicle !== player && !parked.includes(vehicle)) abandon(vehicle);
  } else if (vehicle.hits >= FIRE_HITS && vehicle !== player && !parked.includes(vehicle)) {
    abandon(vehicle); // It's on fire! Nobody stays in that, not even the police.
  }
}

// Sounds are quieter when they're far away.
function loudnessAt(place) {
  return Math.max(0, 1 - Math.hypot(place.x - player.x, place.y - player.y) / 150);
}

// It's on fire, or about to blow! Whoever is driving jumps out and leaves the vehicle behind.
function abandon(vehicle) {
  const wasChasing = responders.includes(vehicle) && isPoliceChaser(vehicle);
  traffic = traffic.filter((other) => other !== vehicle);
  responders = responders.filter((other) => other !== vehicle);
  if (isPoliceCar(vehicle)) loseCruiser(vehicle);
  else if (!vehicle.empty) leaveDriverBehind(vehicle);
  vehicle.speed = 0;
  vehicle.fade = undefined; // turns off the flashing lights
  vehicle.lightsOn = false;
  parked.push(vehicle);

  // Another police car takes its place.
  if (isChasing() && wasChasing) {
    const missing = carsForStars(wantedLevel) - responders.filter(isPoliceChaser).length;
    backupsToSend = Math.max(0, Math.min(backupsToSend + 1, missing));
  }
}

// Remember where the vehicle was hit, so we can draw a dent there.
// Dents are measured from the middle of the vehicle: x is toward the front, y is to the right.
function addDent(vehicle, speed, other) {
  let x = speed > 0 ? vehicle.length / 2 : -vehicle.length / 2;
  let y = (Math.random() - 0.5) * vehicle.width;
  if (other) {
    const gapX = other.x - vehicle.x;
    const gapY = other.y - vehicle.y;
    const ahead = gapX * Math.cos(vehicle.angle) + gapY * Math.sin(vehicle.angle);
    const across = -gapX * Math.sin(vehicle.angle) + gapY * Math.cos(vehicle.angle);
    x = Math.max(-vehicle.length / 2, Math.min(vehicle.length / 2, ahead));
    y = Math.max(-vehicle.width / 2, Math.min(vehicle.width / 2, across));
  }
  // The edge looks jagged because each corner is a random distance from the middle.
  const edge = [];
  for (let i = 0; i < 7; i++) edge.push(0.6 + Math.random() * 0.6);
  if (!vehicle.dents) vehicle.dents = [];
  vehicle.dents.push({ x, y, size: 0.35 + Math.min(Math.abs(speed), 40) * 0.012, edge, scratch: Math.random() * Math.PI });
}

function repairVehicle(vehicle) {
  vehicle.hits = 0;
  vehicle.dents = [];
  vehicle.hitWait = 0;
  vehicle.safeFire = 0;
  vehicle.fuse = 0;
}

function getCooked(message) {
  cookedMessage = message;
  cookedTime = COOKED_SCREEN_TIME; // game.js takes the player to the Bastion after this
  player.speed = 0;
}

// How rough is the engine? 0 is perfect and 1 is terrible.
function engineRoughness() {
  const hits = player.hits || 0;
  if (hits < ROUGH_HITS) return 0;
  return Math.min(1, (hits - ROUGH_HITS + 1) / (FIRE_HITS - ROUGH_HITS + 1));
}

// A smoking vehicle can't go as fast. This is multiplied by its top speed.
function damagedSpeed(vehicle) {
  const hits = vehicle.hits || 0;
  if (hits >= FIRE_HITS) return SLOWEST_SHARE;
  return hits >= SMOKE_HITS ? (1 + SLOWEST_SHARE) / 2 : 1;
}

// ---------- Blowing up ----------

function blowUp(vehicle) {
  vehicle.fuse = 0;
  vehicle.isWreck = true;
  const size = blastSize(vehicle);
  const isHuge = size > 1;
  const deadly = BLAST_DISTANCE * size;
  vehicle.smokeTime = 20 * size; // seconds it keeps smoking
  vehicle.speed = 0;
  explosions.push({ x: vehicle.x, y: vehicle.y, age: 0, size, life: isHuge ? EXPLOSION_TIME * 2 : EXPLOSION_TIME });
  if (isHuge) addFireballs(vehicle, deadly);
  playExplosion(Math.max(isHuge ? 0.5 : 0.2, loudnessAt(vehicle)), isHuge);

  // Other vehicles close by are damaged too. This can set off a chain reaction!
  for (const other of allVehicles().concat(player)) {
    const distance = Math.hypot(vehicle.x - other.x, vehicle.y - other.y);
    if (other === vehicle || other.onFoot) continue;
    // It's stronger and reaches further for everyone but you.
    const wasBurning = other.fuse > 0;
    if (isHuge && distance < deadly) {
      addHits(other, MOST_HITS, 20, vehicle); // Anything this close to a tanker catches fire.
    } else if (other === player) {
      if (distance < (isHuge ? CHAIN_DISTANCE * size : deadly)) addHits(other, BLAST_HITS, 20, vehicle);
    } else if (distance < CHAIN_DISTANCE * size) {
      addHits(other, CHAIN_HITS, 20, vehicle);
    }
    // They go off one after another, instead of all at once.
    if (isHuge && other !== player && !wasBurning && other.fuse > 0) other.fuse += Math.random() * 2;
  }

  // A car protects you from someone else's explosion, but on foot you need to be far away.
  const isInside = vehicle === player;
  const isTooClose = player.onFoot && Math.hypot(vehicle.x - player.x, vehicle.y - player.y) < deadly;
  if ((isInside || isTooClose) && !isGameOver()) {
    getCooked("Your ride is toast, and so are you!");
  }
  if (vehicle === lastCar) lastCar = null; // The mini-map doesn't need to show it any more.
}

// A tanker's fuel throws smaller fireballs all around it, each a little later than the last.
function addFireballs(vehicle, reach) {
  for (let i = 1; i <= 10; i++) {
    const angle = Math.random() * Math.PI * 2;
    const distance = reach * (0.4 + Math.random() * 0.8);
    explosions.push({
      x: vehicle.x + Math.cos(angle) * distance,
      y: vehicle.y + Math.sin(angle) * distance,
      age: -0.13 * i, // it doesn't show until its age reaches 0
      size: 0.6 + Math.random() * 0.7,
      life: EXPLOSION_TIME,
      noRing: true,
    });
  }
}

// How far to move the picture right now, in metres. It's 0 unless a tanker just blew up.
function screenShake() {
  let strength = 0;
  for (const explosion of explosions) {
    if (explosion.size <= 1.5) continue;
    const fading = Math.max(0, 1 - explosion.age / 1.5); // it stops after 1.5 seconds
    const distance = Math.hypot(explosion.x - player.x, explosion.y - player.y);
    strength = Math.max(strength, SHAKE * fading * Math.max(0, 1 - distance / 200));
  }
  return { x: (Math.random() - 0.5) * 2 * strength, y: (Math.random() - 0.5) * 2 * strength };
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second.
function updateDamage(time) {
  const vehicles = player.onFoot ? allVehicles() : allVehicles().concat(player);
  nextPuffIn -= time;
  const isPuffTime = nextPuffIn <= 0;
  if (isPuffTime) nextPuffIn = 0.09;

  for (const vehicle of vehicles) {
    vehicle.hitWait = Math.max(0, (vehicle.hitWait || 0) - time);
    vehicle.safeFire = Math.max(0, (vehicle.safeFire || 0) - time);
    vehicle.smokeTime = Math.max(0, (vehicle.smokeTime || 0) - time);
    const isSmoking = vehicle.isWreck ? vehicle.smokeTime > 0 : vehicle.hits >= SMOKE_HITS;
    if (isPuffTime && isSmoking && splashTime <= 0) addPuff(vehicle);
    if (vehicle.fuse > 0 && splashTime <= 0 && bustedTime <= 0) {
      vehicle.fuse -= time;
      if (vehicle.fuse <= 0) blowUp(vehicle);
    }
  }

  for (const puff of puffs) {
    puff.age += time;
    puff.x += puff.driftX * time;
    puff.y += puff.driftY * time;
  }
  puffs = puffs.filter((puff) => puff.age < puff.life);
  for (const explosion of explosions) explosion.age += time;
  explosions = explosions.filter((explosion) => explosion.age < explosion.life);
}

// Smoke comes out of the engine, at the front.
function addPuff(vehicle) {
  const isBad = vehicle.isWreck || vehicle.hits >= FIRE_HITS;
  const front = vehicle.isWreck ? 0 : vehicle.length * 0.35;
  puffs.push({
    x: vehicle.x + Math.cos(vehicle.angle) * front + (Math.random() - 0.5) * 0.8,
    y: vehicle.y + Math.sin(vehicle.angle) * front + (Math.random() - 0.5) * 0.8,
    driftX: 0.8 + Math.random() * 0.8, // the wind blows it away
    driftY: -1 - Math.random() * 0.8,
    size: (isBad ? 1 : 0.7) * (vehicle.isWreck ? blastSize(vehicle) : 1),
    color: isBad ? "#23282b" : "#c9cfd2",
    age: 0,
    life: 1.2 + Math.random() * 0.8,
  });
}

// ---------- Drawing ----------

// traffic.js calls this right after drawing a vehicle.
function drawDamage(vehicle) {
  const hits = vehicle.hits || 0;
  if (hits === 0) return;
  const l = vehicle.length;
  const w = vehicle.width;
  pen.save();
  pen.translate(vehicle.x, vehicle.y);
  pen.rotate(vehicle.angle);

  // Dents and scratches must stay inside the vehicle's shape.
  pen.beginPath();
  pen.rect(-l / 2, -w / 2, l, w);
  pen.clip();
  for (const dent of vehicle.dents) {
    pen.fillStyle = "rgba(18, 22, 25, 0.6)";
    pen.beginPath();
    dent.edge.forEach(function (reach, i) {
      const angle = (i / dent.edge.length) * Math.PI * 2;
      pen.lineTo(dent.x + Math.cos(angle) * reach * dent.size * 1.3, dent.y + Math.sin(angle) * reach * dent.size);
    });
    pen.closePath();
    pen.fill();
    pen.strokeStyle = "rgba(225, 230, 232, 0.8)"; // bare metal shows through the scratches
    pen.lineWidth = 0.07;
    for (const side of [-0.15, 0.1]) {
      const cos = Math.cos(dent.scratch);
      const sin = Math.sin(dent.scratch);
      pen.beginPath();
      pen.moveTo(dent.x * 0.8 - cos * 0.6 - sin * side, dent.y * 0.8 - sin * 0.6 + cos * side);
      pen.lineTo(dent.x * 0.8 + cos * 0.6 - sin * side, dent.y * 0.8 + sin * 0.6 + cos * side);
      pen.stroke();
    }
  }

  // Broken headlights: one at first, then both.
  pen.fillStyle = "#15191b";
  if (hits >= ROUGH_HITS) pen.fillRect(l / 2 - 0.35, -w / 2 + 0.05, 0.35, 0.6);
  if (hits >= SMOKE_HITS) {
    pen.fillRect(l / 2 - 0.35, w / 2 - 0.65, 0.35, 0.6);
    // The hood is burnt, and the front window is cracked.
    pen.fillStyle = "rgba(15, 18, 20, 0.45)";
    pen.fillRect(l * 0.3, -w * 0.4, l * 0.2, w * 0.8);
    pen.strokeStyle = "#dfe6e9";
    pen.lineWidth = 0.05;
    const glass = vehicle.isTruck || vehicle.type ? l / 2 - 1 : l * 0.2;
    for (const [endX, endY] of [[-0.3, -0.7], [0.3, -0.5], [-0.3, 0.6], [0.3, 0.7], [0.1, -0.1]]) {
      pen.beginPath();
      pen.moveTo(glass, 0.1);
      pen.lineTo(glass + endX, endY * w * 0.55);
      pen.stroke();
    }
  }
  pen.restore();

  if (hits >= FIRE_HITS) drawFlames(vehicle);
}

// Flames flicker because every picture uses new random sizes.
function drawFlames(vehicle) {
  pen.save();
  pen.translate(vehicle.x, vehicle.y);
  pen.rotate(vehicle.angle);
  const size = vehicle.fuse > 0 ? 1.7 : 1; // much bigger when it's about to blow
  for (const [color, scale] of [["#e8431f", 1], ["#ff9d2e", 0.65], ["#ffe27a", 0.35]]) {
    pen.fillStyle = color;
    for (const across of [-0.5, 0, 0.5]) {
      pen.beginPath();
      pen.arc(vehicle.length * 0.36 - Math.random() * 0.4, across * size, (0.45 + Math.random() * 0.3) * scale * size, 0, Math.PI * 2);
      pen.fill();
    }
  }
  pen.restore();
}

// What's left after an explosion: a black, burnt shell.
function drawWreck(vehicle) {
  const l = vehicle.length;
  const w = vehicle.width;
  pen.save();
  pen.translate(vehicle.x, vehicle.y);
  pen.fillStyle = "rgba(20, 20, 20, 0.45)"; // a scorch mark on the ground
  pen.beginPath();
  pen.arc(0, 0, l * 0.75 * blastSize(vehicle), 0, Math.PI * 2);
  pen.fill();
  pen.rotate(vehicle.angle);
  pen.fillStyle = "#26211f";
  pen.fillRect(-l / 2, -w / 2, l, w);
  pen.fillStyle = "#0e0d0d";
  pen.fillRect(-l * 0.36, -w * 0.38, l * 0.64, w * 0.76);
  pen.strokeStyle = "#5a4437"; // rust
  pen.lineWidth = 0.15;
  pen.strokeRect(-l / 2 + 0.1, -w / 2 + 0.1, l - 0.2, w - 0.2);
  pen.restore();
}

// Smoke and explosions go on top of everything on the street.
function drawSmoke() {
  for (const puff of puffs) {
    const howOld = puff.age / puff.life; // 0 is new and 1 is gone
    pen.globalAlpha = 0.55 * (1 - howOld);
    pen.fillStyle = puff.color;
    pen.beginPath();
    pen.arc(puff.x, puff.y, puff.size * (0.6 + howOld * 1.6), 0, Math.PI * 2);
    pen.fill();
  }
  for (const explosion of explosions) {
    if (explosion.age < 0) continue; // this fireball hasn't started yet
    if (!explosion.noRing) drawRing(explosion);
    const howOld = explosion.age / explosion.life;
    const size = explosion.size * BLAST_DISTANCE * 1.4 * (1 - (1 - howOld) ** 4); // grows quickly, then slows down
    for (const [color, scale] of [["#3a3532", 1], ["#e8431f", 0.85], ["#ff9d2e", 0.6], ["#fff1b8", 0.35]]) {
      pen.globalAlpha = 1 - howOld;
      pen.fillStyle = color;
      pen.beginPath();
      pen.arc(explosion.x, explosion.y, size * scale, 0, Math.PI * 2);
      pen.fill();
    }
  }
  pen.globalAlpha = 1;
}

// The shockwave: a ring that spreads out as far as the explosion can damage other vehicles.
function drawRing(explosion) {
  const ringTime = RING_TIME * (explosion.life / EXPLOSION_TIME); // a bigger ring takes longer
  const howFar = explosion.age / ringTime; // 0 is the start and 1 is the full distance
  if (howFar >= 1) return;

  const thickness = (0.4 + 2 * (1 - howFar)) * explosion.size; // gets thinner as it spreads
  pen.globalAlpha = 0.9 * (1 - howFar ** 3); // stays bright, then fades quickly at the end
  pen.strokeStyle = "#fff6dc";
  pen.lineWidth = thickness;
  pen.beginPath();
  pen.arc(explosion.x, explosion.y, Math.max(0, CHAIN_DISTANCE * explosion.size * howFar - thickness / 2), 0, Math.PI * 2);
  pen.stroke();
}
