// This file runs the first responders: police, ambulances and fire trucks.
// Every so often one drives by with its lights on, and the other traffic pulls over. Some have no siren.

// ---------- Settings: change these numbers and see what happens! ----------

const RESPONDER_EVERY = 60;   // about how many seconds between them
const SILENT_CHANCE = 0.35;   // how often one has its lights on but no siren (0 is never, 1 is always)
const RESPONDER_SPEED = 50;   // metres per second (45 is about 160 km/h)
const PULL_OVER_DISTANCE = 110; // drivers this close (in metres) pull over and stop
const CHASE_WARNING = 45;     // the same, for a police car that's chasing you (less time to get out of the way!)
const LIGHTS_PATIENCE = 5;    // if you stop with your lights on, drivers wait this many seconds, then carry on
const LONGEST_TRIP = 35;      // seconds before a siren fades out when it's out of view
const SIREN_FADE = 100;       // how far off the screen you can still hear the siren

const RESPONDER_TYPES = [
  { name: "police", length: 4.9, width: 2, color: "#f4f6f7", stripe: "#1f3f7a", lights: ["#ff2a2a", "#2a6bff"] },
  { name: "ambulance", length: 6.5, width: 2.3, color: "#f4f6f7", stripe: "#e0662b", lights: ["#ff2a2a", "#ffffff"] },
  { name: "fire", length: 9, width: 2.5, color: "#c81e1e", stripe: "#f2d23c", lights: ["#ff2a2a", "#ffffff"] },
];

// ---------- Sending one out ----------

let responders = []; // the first responders on the road now
let nextResponderIn = RESPONDER_EVERY;

// Look for a good route that starts off the screen and drives through the view.
function sendResponder() {
  const reach = canvas.width / 2 / WIDEST_ZOOM + SIREN_FADE;
  const roads = MAP.roads.filter(function (road) {
    return road.kmh && road.w >= 9 && road.right > player.x - reach && road.left < player.x + reach &&
      road.bottom > player.y - reach && road.top < player.y + reach;
  });
  if (roads.length === 0) return;

  let best = null;
  let bestScore = 60; // it must be on the screen for at least this many metres
  for (let i = 0; i < 80; i++) {
    const candidate = makeResponder(roads[Math.floor(Math.random() * roads.length)]);
    const score = candidate ? scoreRoute(candidate) : 0;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  if (best) {
    best.silent = Math.random() < SILENT_CHANCE;
    responders.push(best);
  }
}

function makeResponder(road) {
  let from = Math.floor(Math.random() * (road.p.length / 2 - 1));
  let to = from + 1;
  if (!road.one && Math.random() < 0.5) [from, to] = [to, from];
  const step = makeStep(road, from, to);
  const off = distanceOffScreen(step.x, step.y);
  if (off < 70 || off > SIREN_FADE) return null;

  const type = RESPONDER_TYPES[Math.floor(Math.random() * RESPONDER_TYPES.length)];
  const vehicle = newResponder(type, step.x, step.y, Math.atan2(step.dy, step.dx));
  vehicle.path.push({ x: step.x, y: step.y, step: step, at: 0 });
  planAhead(vehicle);
  placeVehicle(vehicle);
  return vehicle;
}

function newResponder(type, x, y, angle) {
  return {
    type: type,
    isTruck: type.name !== "police" || type.isSwat === true, // the big ones have a deep horn
    hornPitch: 1,
    bumped: 0, // counts down after the player bumps into it
    silent: false, // true if its lights are on but its siren is off
    policeWait: 0, // how long another first responder has been in its way
    squeezeTime: 0, // counts down while it may squeeze past others that are going home
    leaving: false, // true when a chase is over and it's going home
    trail: null, // chase.js uses this during a police chase
    length: type.length,
    width: type.width,
    usesMiddle: true, // drive down the middle of the road, between the stopped cars
    lookAhead: 450, // it's fast, so it has to plan further ahead
    lane: 0,
    visited: new Set(), // where it has been, so it doesn't drive in circles
    age: 0, // seconds since it set out
    fade: 1, // turns the siren down once the trip is over
    path: [], // points along its route
    along: 0,
    planned: 0,
    stepIndex: 0,
    shift: 0,
    waiting: 0,
    pushing: 0,
    blocked: 0, // how long the player has been in the way
    goAround: 0,
    stunned: 0,
    honkWait: 0,
    ending: false,
    speed: RESPONDER_SPEED * 0.6,
    x: x,
    y: y,
    angle: angle,
    frontX: x,
    frontY: y,
  };
}

// A better route spends longer on the screen and has fewer sharp corners.
function scoreRoute(vehicle) {
  let score = 0;
  for (let at = 0; at < vehicle.planned; at += 10) {
    const point = pointOnPath(vehicle.path, at);
    if (distanceOffScreen(point.x, point.y) === 0) score += 10;
  }
  for (let k = 1; k < vehicle.path.length - 1; k++) {
    const straightness = cornerStraightness(vehicle.path, k);
    if (straightness < -0.8) return 0; // no U-turns
    if (straightness < 0.7) score -= 30;
  }
  return score;
}

function cornerStraightness(path, k) {
  const before = path[k - 1].step;
  const after = path[k].step;
  return before.dx * after.dx + before.dy * after.dy;
}

// ---------- Checking what's in the way ----------

// Where is this vehicle, compared with the first responder's route?
// "ahead" is how far along the route it is, and "side" is how far to the right of it.
function placeOnRoute(responder, other) {
  const path = responder.path;
  let nearest = Infinity;
  let place = null;
  for (let k = responder.stepIndex; k < path.length - 1; k++) {
    const a = path[k];
    const b = path[k + 1];
    if (a.at > responder.along + 200) break;
    const length = b.at - a.at || 1;
    const dx = (b.x - a.x) / length;
    const dy = (b.y - a.y) / length;
    const t = Math.max(0, Math.min(length, (other.x - a.x) * dx + (other.y - a.y) * dy));
    const gapX = other.x - a.x - dx * t;
    const gapY = other.y - a.y - dy * t;
    const distance = Math.hypot(gapX, gapY);
    if (distance < nearest) {
      nearest = distance;
      const onRight = -gapX * dy + gapY * dx >= 0;
      place = { ahead: a.at + t - responder.along, side: onRight ? distance : -distance, angle: Math.atan2(dy, dx) };
    }
  }
  return place;
}

// How much space is there before the first responder reaches this vehicle?
// The answer is Infinity if the vehicle isn't in the way.
function spaceBeforeResponderHits(responder, other) {
  if (responder.trail) return Infinity; // It isn't following a route during a chase.
  const place = placeOnRoute(responder, other);
  if (!place || place.ahead <= 0) return Infinity;
  const cos = Math.abs(Math.cos(other.angle - place.angle));
  const sin = Math.abs(Math.sin(other.angle - place.angle));
  const halfAcross = (other.width * cos + other.length * sin) / 2;
  const halfAlong = (other.length * cos + other.width * sin) / 2;
  if (Math.abs(place.side - responder.shift) > responder.width / 2 + halfAcross + 0.2) return Infinity;
  return Math.max(0, place.ahead - halfAlong - responder.length * 0.2 - 2);
}

// Try different positions across the road, and pick the one with the most space ahead.
// The answer is how far to the right of the middle to drive.
function findBestGap(responder, road) {
  // When the player has blocked the road for a while, only worry about getting around them.
  const goingAround = responder.goAround > 0;
  const others = goingAround ? [] : allVehicles().filter(function (other) {
    if (responders.includes(other) && canSqueezePast(responder, other)) return false;
    return other !== responder && !other.spot;
  });
  const obstacles = (splashTime <= 0 ? others.concat(player) : others).concat(concrete); // barriers.js
  const blocks = [];
  for (const other of obstacles) {
    const place = placeOnRoute(responder, other);
    if (!place || place.ahead > 70 || Math.abs(place.side) > 12) continue;
    const cos = Math.abs(Math.cos(other.angle - place.angle));
    const sin = Math.abs(Math.sin(other.angle - place.angle));
    const halfAlong = (other.length * cos + other.width * sin) / 2;
    if (place.ahead <= 0 && Math.hypot(other.x - responder.x, other.y - responder.y) > responder.length) continue;
    blocks.push({
      space: Math.max(0, place.ahead - halfAlong),
      side: place.side,
      needed: responder.width / 2 + (other.width * cos + other.length * sin) / 2 + 0.4,
    });
  }

  const room = goingAround ? road.w / 2 + 4 : road.w / 2 - 0.5; // use the shoulder if we must
  let best = 0;
  let bestScore = -Infinity;
  for (let shift = -room; shift <= room; shift += 0.5) {
    let space = 70;
    for (const block of blocks) {
      if (Math.abs(block.side - shift) < block.needed) space = Math.min(space, block.space);
    }
    // Stay near the middle, and don't swerve, unless it's worth it.
    const score = space - Math.abs(shift) * 2 - Math.abs(shift - responder.shift) * 2;
    if (score > bestScore) {
      best = shift;
      bestScore = score;
    }
  }
  return best;
}

// ---------- Driving the first responder ----------

function driveResponder(responder, time) {
  responder.honkWait = Math.max(0, responder.honkWait - time);
  responder.squeezeTime = Math.max(0, responder.squeezeTime - time);
  if (responder.trail) {
    driveChase(responder, time);
    return;
  }
  responder.bumped = Math.max(0, responder.bumped - time);

  const path = responder.path;
  let i = 0;
  while (i < path.length - 2 && path[i + 1].at < responder.along) i++;
  responder.stepIndex = i;

  // Red lights and speed limits don't matter, but corners still do.
  const slowing = 9;
  let speed = RESPONDER_SPEED;
  for (let k = i + 1; k < path.length - 1; k++) {
    const straightness = cornerStraightness(path, k);
    if (straightness < 0.95) {
      const cornerSpeed = straightness > 0.75 ? 18 : straightness > -0.8 ? 8 : 3;
      const distance = Math.max(0, path[k].at - responder.along - 4);
      speed = Math.min(speed, Math.sqrt(cornerSpeed * cornerSpeed + 2 * slowing * distance));
    }
  }

  // Steer toward the widest gap between the other vehicles.
  const shift = findBestGap(responder, path[i].step.road);
  const shiftSpeed = Math.max(1.2, Math.min(5, responder.speed * 0.4));
  responder.shift = moveToward(responder.shift, shift, shiftSpeed * time);
  if (splashTime <= 0 && responder.bumped <= 0) {
    speed = Math.min(speed, Math.sqrt(2 * slowing * spaceBeforeResponderHits(responder, player)));
  }

  // If the player keeps blocking the way, go around them on the shoulder.
  responder.goAround = Math.max(0, responder.goAround - time);
  responder.blocked = responder.speed < 1 && responder.stunned <= 0 ? responder.blocked + time : 0;
  if (responder.blocked > 3) {
    responder.blocked = 0;
    responder.goAround = 8;
    responder.pushing = 8;
  }

  // Slow down for drivers who haven't moved over yet. If one is stuck, squeeze past.
  let trafficSpeed = Infinity;
  for (const other of traffic.concat(parked)) {
    if (other.spot) continue; // It's in a parking lot, not on the road.
    const space = spaceBeforeResponderHits(responder, other);
    trafficSpeed = Math.min(trafficSpeed, Math.sqrt(other.speed * other.speed + 2 * slowing * space));
  }
  // Slow down for other first responders too, such as a police roadblock.
  for (const other of responders) {
    if (other === responder || canSqueezePast(responder, other)) continue;
    const space = spaceBeforeResponderHits(responder, other);
    const theirSpeed = Math.max(0, other.speed * Math.cos(other.angle - responder.angle)); // 0 if they're coming at us
    speed = Math.min(speed, Math.sqrt(theirSpeed * theirSpeed + 2 * slowing * space + 4));
  }
  for (const block of concrete) {
    speed = Math.min(speed, Math.sqrt(2 * slowing * spaceBeforeResponderHits(responder, block) + 1));
  }
  if (isInWire(responder)) speed = Math.min(speed, WIRE_SPEED);
  if (responder.pushing > 0) {
    responder.pushing -= time;
    speed = Math.min(speed, 10);
  } else {
    speed = Math.min(speed, trafficSpeed);
    responder.waiting = trafficSpeed < 3 ? responder.waiting + time : 0;
    if (responder.waiting > 1) {
      responder.waiting = 0;
      responder.pushing = 2;
    }
  }

  if (responder.stunned > 0) {
    responder.stunned -= time;
    speed = 0;
  }
  responder.speed = moveToward(responder.speed, speed, (speed < responder.speed ? 14 : 10) * time);

  // Move, but never through the player or another first responder.
  const canHit = responders.filter((other) => other !== responder && !canSqueezePast(responder, other) && !vehiclesTouch(responder, other));
  const wasInConcrete = touchesConcrete(responder);
  const { x, y, angle, frontX, frontY, along } = responder;
  responder.along += responder.speed * time;
  planAhead(responder);
  placeVehicle(responder);
  if (splashTime <= 0 && vehiclesTouch(responder, player)) {
    honk(responder);
    const isPolice = responder.type.name === "police";
    if (isPolice && !player.onFoot && Math.abs(player.speed) > 1) startChase(responder);
    // Ambulances and fire trucks push the player aside. If there's no room, they go around.
    if (isPolice || !shovePlayer(responder)) {
      Object.assign(responder, { x, y, angle, frontX, frontY, along, speed: 0 });
      responder.goAround = 8;
      responder.pushing = 8;
    }
    return;
  }
  const hit = canHit.find((other) => vehiclesTouch(responder, other));
  if (hit) {
    hitResponder(responder, hit, time); // chase.js
    Object.assign(responder, { x, y, angle, frontX, frontY, along, speed: 0 });
  } else if (!wasInConcrete && touchesConcrete(responder)) {
    Object.assign(responder, { x, y, angle, frontX, frontY, along, speed: 0 });
  } else {
    responder.policeWait = Math.max(0, responder.policeWait - time * 0.3);
  }
}

// ---------- Making the other traffic pull over ----------

let stoppedWithLights = 0; // how many seconds you've been stopped with your lights on

// Is the player driving a first responder's vehicle with its lights on?
function playerHasLightsOn() {
  return Boolean(player.type && player.lightsOn) && !player.isWreck && splashTime <= 0 && stoppedWithLights < LIGHTS_PATIENCE;
}

// Is this vehicle close to the player's flashing lights, and not behind them?
function seesPlayerLights(vehicle) {
  if (!playerHasLightsOn()) return false;
  const gapX = vehicle.x - player.x;
  const gapY = vehicle.y - player.y;
  const isBehind = gapX * Math.cos(player.angle) + gapY * Math.sin(player.angle) < 0;
  return Math.hypot(gapX, gapY) < (isBehind ? 25 : PULL_OVER_DISTANCE);
}

// Is this vehicle sideways across the road, right in front of the player?
function isCrossingPlayer(vehicle) {
  const dx = Math.cos(player.angle);
  const dy = Math.sin(player.angle);
  const gapX = vehicle.x - player.x;
  const gapY = vehicle.y - player.y;
  const turned = Math.abs(Math.sin(vehicle.angle - player.angle));
  const sideways = Math.abs(-gapX * dy + gapY * dx);
  return turned > 0.7 && gapX * dx + gapY * dy > 0 && sideways < (player.width + vehicle.length) / 2 + 1;
}

// Drivers stop while the first responder is close, until it has gone past.
function hearsSiren(vehicle) {
  if (seesPlayerLights(vehicle)) return true;
  return responders.some(function (responder) {
    const gapX = vehicle.x - responder.x;
    const gapY = vehicle.y - responder.y;
    const distance = Math.hypot(gapX, gapY);
    const isBehind = gapX * Math.cos(responder.angle) + gapY * Math.sin(responder.angle) < 0;
    return distance < (isBehind ? 25 : isChaser(responder) ? CHASE_WARNING : PULL_OVER_DISTANCE);
  });
}

// Where should a vehicle stop, measured to the right of the road's centre line?
function pullOverOffset(road, lane) {
  const lanes = road.lanes || 1;
  const useLane = Math.min(lane, lanes - 1);
  // On a one-way road with several lanes, the left half pulls over to the left.
  const goLeft = road.one && lanes > 1 && useLane < lanes / 2;
  const lanesFromEdge = goLeft ? useLane : lanes - 1 - useLane;
  const offset = road.w / 2 - 0.3 - lanesFromEdge * 2.6;
  return goLeft ? -offset : offset;
}

// traffic.js asks this how fast a vehicle may go. It also moves the vehicle to the side.
function makeWay(vehicle, speed, time) {
  const pullOver = hearsSiren(vehicle);
  const road = vehicle.road;
  const target = pullOver ? pullOverOffset(road, vehicle.lane) - laneOffset(road, vehicle.lane) : vehicle.passing ? vehicle.passing.shift : curbShift(vehicle); // taxis.js
  if (pullOver || vehicle.passing || vehicle.speed > 0.5) {
    vehicle.shift = moveToward(vehicle.shift, target, 1.8 * time);
  }
  if (!pullOver) return speed;
  // Anyone right in the way keeps moving until they're clear.
  const inTheWay = responders.some((responder) => spaceBeforeResponderHits(responder, vehicle) < Infinity);
  if (inTheWay || (seesPlayerLights(vehicle) && isCrossingPlayer(vehicle))) return Math.min(speed, 8);
  return Math.abs(target - vehicle.shift) > 0.2 ? Math.min(speed, 2.5) : 0;
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second.
function updateResponder(time) {
  stoppedWithLights = player.lightsOn && Math.abs(player.speed) < 1 ? stoppedWithLights + time : 0;
  nextResponderIn -= time;
  if (responders.length === 0 && nextResponderIn <= 0) {
    sendResponder();
    // Wait a random time, so you can't predict them. If there was no good road, try again soon.
    nextResponderIn = responders.length > 0 ? RESPONDER_EVERY * (0.7 + Math.random() * 0.6) : 3;
  }

  for (const responder of responders) {
    driveResponder(responder, time);
    // After a while, let the siren fade away once it's off the screen.
    responder.age += time;
    if (!isChaser(responder) && !responder.scene && responder.age > LONGEST_TRIP && distanceOffScreen(responder.x, responder.y) > 10) {
      responder.fade -= time / 3;
    }
  }
  responders = responders.filter(function (responder) {
    if (isChaser(responder)) return true; // It never gives up during a chase.
    if (responder.scene) return distanceOffScreen(responder.x, responder.y) < RESCUE_RANGE;
    if (responder.empty) return true; // It has to wait for its officer.
    const atTheEnd = !responder.trail && responder.ending && responder.along >= responder.planned;
    const tooFar = distanceOffScreen(responder.x, responder.y) > SIREN_FADE + 20;
    return responder.fade > 0 && !atTheEnd && !tooFar;
  });

  updateChase(time);
  playLoudestSiren();
}

// We have one siren sound, so play it for whoever is loudest.
function playLoudestSiren() {
  let loudest = null;
  let loudness = 0;
  for (const responder of responders) {
    if (responder.silent) continue;
    // The siren gets louder as it comes near the screen, and fades as it leaves.
    const off = distanceOffScreen(responder.x, responder.y);
    const theirs = Math.max(0, 1 - off / SIREN_FADE) ** 2 * responder.fade;
    if (theirs > loudness) {
      loudest = responder;
      loudness = theirs;
    }
  }
  if (loudest === null || isGameOver()) {
    updateSiren(null, 0, 1);
    return;
  }
  // Sounds coming toward you are higher, and sounds going away are lower.
  const gapX = player.x - loudest.x;
  const gapY = player.y - loudest.y;
  const distance = Math.hypot(gapX, gapY) || 1;
  const comingAtUs = ((Math.cos(loudest.angle) * gapX + Math.sin(loudest.angle) * gapY) / distance) * loudest.speed;
  updateSiren(loudest.type.name, loudness, 343 / (343 - comingAtUs));
}

// game.js calls this when the player presses L. It only works in a first responder's vehicle.
// The lights flash without a siren, and stay on if you get out. Traffic pulls over while you drive with them on.
function toggleLights() {
  if (!canUseHorn() || !player.type) return;
  player.lightsOn = !player.lightsOn;
  playSwitch(); // sound.js
}

// ---------- Drawing ----------

function drawResponder(responder) {
  if (distanceOffScreen(responder.x, responder.y) > 10) return;
  const type = responder.type;
  const l = type.length;
  const w = type.width;
  pen.save();
  pen.translate(responder.x, responder.y);
  pen.rotate(responder.angle);

  pen.fillStyle = type.color;
  pen.fillRect(-l / 2, -w / 2, l, w);
  pen.fillStyle = type.stripe; // a stripe along each side
  pen.fillRect(-l / 2, -w / 2 + 0.1, l, 0.3);
  pen.fillRect(-l / 2, w / 2 - 0.4, l, 0.3);
  pen.fillStyle = "#1c2830"; // front window
  pen.fillRect(l / 2 - 1.5, -w * 0.4, 0.7, w * 0.8);

  if (type.isSwat) {
    drawSwatRoof(l, w); // swat.js
  } else if (type.name === "police") {
    pen.fillRect(-l * 0.36, -w * 0.4, l * 0.1, w * 0.8); // back window
  } else if (type.name === "ambulance") {
    pen.fillStyle = "#1d5fae"; // a blue cross on the roof
    pen.fillRect(-1.9, -0.2, 1.4, 0.4);
    pen.fillRect(-1.4, -0.7, 0.4, 1.4);
  } else {
    pen.fillStyle = "#d5dadd"; // a ladder on the roof
    pen.fillRect(-l / 2 + 0.5, -0.5, l - 3.4, 0.15);
    pen.fillRect(-l / 2 + 0.5, 0.35, l - 3.4, 0.15);
    for (let x = -l / 2 + 0.7; x < l / 2 - 3; x += 0.6) pen.fillRect(x, -0.5, 0.12, 1);
  }

  // The lights go off when you take it, until you press L. (Only first responders on duty have a "fade".)
  if (responder.fade === undefined && !responder.lightsOn) {
    pen.restore();
    return;
  }

  // Two flashing lights take turns, with a soft glow around the one that's on.
  const leftIsOn = Math.floor(lightClock * 5) % 2 === 0;
  drawFlasher(l / 2 - 2, -w * 0.25, type.lights[0], leftIsOn);
  drawFlasher(l / 2 - 2, w * 0.25, type.lights[1], !leftIsOn);
  pen.restore();
}

function drawFlasher(x, y, color, isOn) {
  pen.fillStyle = color;
  pen.globalAlpha = isOn ? 0.3 : 0;
  pen.beginPath();
  pen.arc(x, y, 2.6, 0, Math.PI * 2);
  pen.fill();
  pen.globalAlpha = isOn ? 1 : 0.35;
  pen.fillRect(x - 0.3, y - 0.4, 0.6, 0.8);
  pen.globalAlpha = 1;
}
