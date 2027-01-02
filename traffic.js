// This file runs the traffic. Vehicles only exist near the part of the city you can see.
// They appear just off the screen, drive around, and are removed once they're out of view.

// ---------- Settings: change these numbers and see what happens! ----------

const TRAFFIC_COUNT = 30;     // the most vehicles at one time, by day (0 turns traffic off)
const TRUCK_SHARE = 0.3;      // 0.3 means 30 out of every 100 are work vehicles (see trucks.js)
const TRAFFIC_GAP = 25;       // new vehicles appear at least this many metres apart
const JAM_SIZE = 5;           // drivers start honking when you hold up this many vehicles
const JAM_PATIENCE = 3;       // seconds they wait before they start
const TRAFFIC_COLORS = ["#f2f2f0", "#2b2f33", "#9aa3a8", "#2d5f9e", "#3f7d54", "#c9a227", "#7a3b69"];

// ---------- Which roads connect to which ----------

// Roads that share a point are joined there. This list remembers every road at each point,
// so a vehicle can look up where it's allowed to go next.
const junctions = new Map();

function pointName(road, i) {
  return road.p[i * 2] + "," + road.p[i * 2 + 1];
}

for (const road of MAP.roads) {
  if (!road.kmh) continue; // Traffic stays out of driveways and parking lots.
  for (let i = 0; i < road.p.length / 2; i++) {
    const name = pointName(road, i);
    if (!junctions.has(name)) junctions.set(name, []);
    junctions.get(name).push({ road: road, i: i });
  }
}

// A step is one short, straight piece of road, driven in one direction.
function makeStep(road, from, to) {
  const x = road.p[from * 2];
  const y = road.p[from * 2 + 1];
  const endX = road.p[to * 2];
  const endY = road.p[to * 2 + 1];
  const length = Math.hypot(endX - x, endY - y);
  const stop = road.stops && road.stops[from + ">" + to]; // the stop line on this step, if any
  return { road, from, to, stop, x, y, endX, endY, dx: (endX - x) / length, dy: (endY - y) / length };
}

// How far right of the road's centre line should a vehicle drive?
function laneOffset(road, lane) {
  const lanes = road.lanes || 1; // lanes in each direction
  const useLane = Math.min(lane, lanes - 1); // lane 0 is the left lane
  if (road.one) {
    // One-way: the lanes are spread across the whole road.
    const laneWidth = Math.min(road.w / lanes, 3.7);
    return (useLane - (lanes - 1) / 2) * laneWidth;
  }
  // Two-way: stay on the right-hand side of the centre line.
  const laneWidth = Math.min(road.w / 2 / lanes, 3.7);
  return (useLane + 0.5) * laneWidth;
}

// Choose where to go at the end of a step. The answer is null at a dead end.
// "visited" is a list of places to avoid, so first responders don't drive in circles.
function chooseNextStep(step, visited) {
  let choices = [];
  let total = 0;
  for (const place of junctions.get(pointName(step.road, step.to))) {
    for (const direction of [1, -1]) {
      const to = place.i + direction;
      if (to < 0 || to >= place.road.p.length / 2) continue;
      if (direction === -1 && place.road.one) continue; // Never go the wrong way!
      const next = makeStep(place.road, place.i, to);
      const straightness = step.dx * next.dx + step.dy * next.dy; // 1 is straight, -1 is a U-turn
      if (straightness < -0.8) continue;
      // Prefer going straight and staying on big roads.
      const chance = next.road.w * (straightness > 0.85 ? 6 : 1);
      choices.push({ next, chance });
    }
  }
  if (visited) {
    const fresh = choices.filter(function (choice) {
      return !visited.has(pointName(choice.next.road, choice.next.to));
    });
    if (fresh.length > 0) choices = fresh;
  }
  for (const choice of choices) total += choice.chance;
  let pick = Math.random() * total;
  for (const choice of choices) {
    pick -= choice.chance;
    if (pick <= 0) return choice.next;
  }
  // At a dead end, turn around if the road is two-way.
  return step.road.one ? null : makeStep(step.road, step.to, step.from);
}

// ---------- Following a lane ----------

// The point where a vehicle's lane passes from one step to the next.
function laneCorner(vehicle, step, next) {
  // First responders drive down the middle of the road.
  const offset = vehicle.usesMiddle ? 0 : (laneOffset(step.road, vehicle.lane) + laneOffset(next.road, vehicle.lane)) / 2;
  const straightness = step.dx * next.dx + step.dy * next.dy;
  const size = straightness < -0.8 ? 0 : offset / (1 + straightness);
  // (-dy, dx) points to the right of a vehicle travelling along (dx, dy).
  return { x: next.x + (-step.dy - next.dy) * size, y: next.y + (step.dx + next.dx) * size, step: next };
}

// Plan the route a little way ahead. "path" is a list of points along the lane.
function planAhead(vehicle) {
  const path = vehicle.path;
  while (!vehicle.ending && vehicle.planned - vehicle.along < vehicle.lookAhead) {
    const last = path[path.length - 1];
    const next = chooseNextStep(last.step, vehicle.visited);
    if (next === null) {
      vehicle.ending = true;
      return;
    }
    if (vehicle.visited) vehicle.visited.add(pointName(next.road, next.to));
    const corner = laneCorner(vehicle, last.step, next);
    corner.at = last.at + Math.hypot(corner.x - last.x, corner.y - last.y);
    path.push(corner);
    vehicle.planned = corner.at;
  }
  // Forget the parts that are well behind.
  while (path.length > 2 && path[1].at < vehicle.along - 15) {
    path.shift();
    vehicle.stepIndex = Math.max(0, vehicle.stepIndex - 1);
  }
}

function pointOnPath(path, at) {
  let i = 0;
  while (i < path.length - 2 && path[i + 1].at < at) i++;
  const a = path[i];
  const b = path[i + 1];
  const t = Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at || 1)));
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// Average a few points, so vehicles take corners in a curve instead of a sharp angle.
function smoothPoint(path, at) {
  let x = 0;
  let y = 0;
  for (let k = -4; k <= 4; k++) {
    const point = pointOnPath(path, at + k);
    x += point.x / 9;
    y += point.y / 9;
  }
  return { x, y };
}

// The front follows the lane, and the back is pulled along behind it, like a real vehicle.
function placeVehicle(vehicle) {
  const knock = vehicle.knock || { x: 0, y: 0, turn: 0 }; // how far a crash knocked it from its lane (ramming.js)
  const laneAngle = vehicle.angle - knock.turn;
  const front = smoothPoint(vehicle.path, vehicle.along);
  if (vehicle.shift !== 0) {
    // Move sideways, at a right angle to the lane.
    const behind = smoothPoint(vehicle.path, vehicle.along - 1);
    const ahead = smoothPoint(vehicle.path, vehicle.along + 1);
    const length = Math.hypot(ahead.x - behind.x, ahead.y - behind.y) || 1;
    front.x += (-(ahead.y - behind.y) / length) * vehicle.shift;
    front.y += ((ahead.x - behind.x) / length) * vehicle.shift;
  }
  const wheelbase = vehicle.length * 0.6;
  const backX = vehicle.frontX - Math.cos(laneAngle) * wheelbase;
  const backY = vehicle.frontY - Math.sin(laneAngle) * wheelbase;
  const angle = Math.atan2(front.y - backY, front.x - backX);
  vehicle.frontX = front.x;
  vehicle.frontY = front.y;
  vehicle.x = front.x - Math.cos(angle) * wheelbase * 0.5 + knock.x;
  vehicle.y = front.y - Math.sin(angle) * wheelbase * 0.5 + knock.y;
  vehicle.angle = angle + knock.turn;
}

// ---------- Adding and removing vehicles ----------

let traffic = [];
let fillView = true; // At the start, vehicles may appear on the screen too.

// How far is this place past the edge of the widest view? The answer is 0 if it's inside.
function distanceOffScreen(x, y) {
  const pastX = Math.abs(x - player.x) - canvas.width / 2 / WIDEST_ZOOM;
  const pastY = Math.abs(y - player.y) - canvas.height / 2 / WIDEST_ZOOM;
  return Math.max(0, pastX, pastY);
}

function tryToAddVehicle() {
  // Pick a random piece of road nearby.
  const road = near.roads[Math.floor(Math.random() * near.roads.length)];
  if (!road || !road.kmh) return;
  let from = Math.floor(Math.random() * (road.p.length / 2 - 1));
  let to = from + 1;
  if (!road.one && Math.random() < 0.5) [from, to] = [to, from];
  const step = makeStep(road, from, to);

  const vehicle = {
    isTruck: false,
    length: 4.6,
    width: 1.9,
    color: TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)],
    lane: Math.floor(Math.random() * (road.lanes || 1)),
    mood: 0.85 + Math.random() * 0.25, // Some drivers are faster than others.
    along: 0,
    stepIndex: 0, // which part of its path the vehicle is on
    planned: 0,
    waiting: 0,
    stunned: 0,
    pushing: 0,
    lookAhead: 80, // how many metres of road to plan in advance
    shift: 0, // how far it has pulled over, to the right of its lane
    honkWait: 0,
    ramWait: 0, // counts down after the player rams it
    hornPitch: 0.88 + Math.random() * 0.24, // so every horn sounds a little different
    braking: false,
    ending: false,
  };

  if (Math.random() < (isNight() ? TAXI_NIGHT_SHARE : TAXI_SHARE)) {
    makeTaxi(vehicle); // taxis.js
  } else if (Math.random() < TRUCK_SHARE) {
    const kind = pickWorkVehicle(WORK_VEHICLES.filter((choice) => !choice.bigRoads || road.w >= BIG_ROAD));
    if (kind) makeWorkVehicle(vehicle, kind);
  }

  const offset = laneOffset(road, vehicle.lane);
  vehicle.path = [{ x: step.x - step.dy * offset, y: step.y + step.dx * offset, step: step, at: 0 }];
  planAhead(vehicle);
  if (vehicle.path.length < 2) return;
  vehicle.along = Math.random() * vehicle.path[1].at;
  vehicle.angle = Math.atan2(step.dy, step.dx);
  const front = smoothPoint(vehicle.path, vehicle.along);
  vehicle.frontX = front.x;
  vehicle.frontY = front.y;
  placeVehicle(vehicle);
  vehicle.speed = (road.kmh / 3.6) * 0.7;

  // Only use places just past the edge of the screen, with nobody else close by.
  const off = distanceOffScreen(vehicle.x, vehicle.y);
  if (off > 60 || (off < 10 && !fillView)) return;
  if (Math.hypot(vehicle.x - player.x, vehicle.y - player.y) < TRAFFIC_GAP) return;
  for (const other of traffic.concat(parked)) {
    if (other.spot) continue; // It's in a parking lot, not on the road.
    if (Math.hypot(vehicle.x - other.x, vehicle.y - other.y) < TRAFFIC_GAP) return;
  }
  traffic.push(vehicle);
}

// Start fresh after the player jumps to a new place.
function resetTraffic() {
  traffic = traffic.filter(function (vehicle) {
    return Math.hypot(vehicle.x - player.x, vehicle.y - player.y) > 15 && distanceOffScreen(vehicle.x, vehicle.y) < 60;
  });
  fillView = traffic.length === 0;
  responders = [];
  officers = [];
  people = [];
  fillStreets = true;
  stopRescue();
  stopFires(); // fires.js
  stopChase();
  removeBarriers(); // barriers.js
  helicopter = null;
}

// ---------- Not hitting things ----------

// Do two vehicles overlap? Each one is a rectangle that can point in any direction.
function vehiclesTouch(a, b) {
  const gapX = b.x - a.x;
  const gapY = b.y - a.y;
  if (Math.hypot(gapX, gapY) > (a.length + b.length) / 2 + 2) return false;
  // If we can find a direction where there's space between them, they don't touch.
  for (const angle of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let reach = 0;
    for (const v of [a, b]) {
      const cos = Math.cos(v.angle);
      const sin = Math.sin(v.angle);
      reach += (Math.abs(cos * dx + sin * dy) * v.length + Math.abs(-sin * dx + cos * dy) * v.width) / 2;
    }
    if (Math.abs(gapX * dx + gapY * dy) > reach) return false;
  }
  return true;
}

// Which vehicle has the player just hit? The answer is undefined if there isn't one.
// "overlapping" is a list of vehicles that don't count, because the player is driving out of them.
function findHitVehicle(overlapping) {
  return allVehicles().find(function (vehicle) {
    return !overlapping.includes(vehicle) && vehiclesTouch(vehicle, player);
  });
}

// Honk after a crash. Each driver waits a few seconds before honking again.
function honk(vehicle) {
  if (vehicle.honkWait > 0) return;
  vehicle.honkWait = 3;
  const distance = Math.hypot(vehicle.x - player.x, vehicle.y - player.y);
  playHonk(vehicle.isTruck, 1 - distance / 150, vehicle.hornPitch); // quieter when it's far away
}

// Honk when two traffic vehicles clip each other. We remember who was already
// touching, so each bump only gets one honk.
let bumps = new Set();

function honkAtBumps() {
  const bumpsNow = new Set();
  for (let i = 0; i < traffic.length; i++) {
    for (let j = i + 1; j < traffic.length; j++) {
      if (vehiclesTouch(traffic[i], traffic[j])) {
        const pair = traffic[i].id + " and " + traffic[j].id;
        bumpsNow.add(pair);
        if (!bumps.has(pair)) honk(traffic[i]);
      }
    }
  }
  bumps = bumpsNow;
}

// ---------- Honking at the player for blocking traffic ----------

let jamTime = 0; // how long the player has been holding up traffic
let nextJamHonk = 0;

// Make a list of everyone who is stuck because of the player.
function findJam() {
  // Start with the vehicles stopped right behind the player.
  const jam = traffic.filter(function (vehicle) {
    return vehicle.speed < 1 && !hearsSiren(vehicle) && safeSpeedBehind(vehicle, player) < 1.5;
  });
  // Then add whoever is stopped behind them, and whoever is behind those, and so on.
  for (const front of jam) {
    for (const vehicle of traffic) {
      if (jam.includes(vehicle) || vehicle.speed >= 1 || hearsSiren(vehicle)) continue;
      const space = spaceOnRoute(vehicle, front);
      if (space !== null && space < 6) jam.push(vehicle);
    }
  }
  return jam;
}

// Is the player stopped for a good reason? Then nobody should honk.
function playerIsWaiting(jam) {
  const dx = Math.cos(player.angle);
  const dy = Math.sin(player.angle);
  // Is there a red or yellow light just ahead?
  const atLight = stopLines.some(function (line) {
    const gapX = line.p[0] - player.x;
    const gapY = line.p[1] - player.y;
    const ahead = gapX * dx + gapY * dy;
    const sideways = Math.abs(-gapX * dy + gapY * dx);
    const sameWay = Math.cos(line.angle - player.angle) > 0.8;
    return sameWay && ahead > -1 && ahead < 15 && sideways < line.road.w / 2 && lightColor(line) !== "green";
  });
  if (atLight) return true;
  // Is the player stuck behind someone else?
  return traffic.some(function (vehicle) {
    const sameWay = Math.cos(vehicle.angle - player.angle) > 0.7;
    return sameWay && !jam.includes(vehicle) && vehicle.speed < 1 && safeSpeedBehind(player, vehicle) < 8;
  });
}

function honkAtPlayer(time) {
  const jam = splashTime <= 0 && Math.abs(player.speed) < 3 ? findJam() : [];
  if (jam.length < JAM_SIZE || playerIsWaiting(jam)) {
    jamTime = 0;
    return;
  }
  jamTime += time;
  nextJamHonk -= time;
  if (jamTime > JAM_PATIENCE && nextJamHonk <= 0) {
    honk(jam[Math.floor(Math.random() * jam.length)]);
    // More vehicles, and a longer wait, mean more honking.
    const anger = Math.min(jam.length / JAM_SIZE + jamTime / 20, 4);
    nextJamHonk = (0.5 + Math.random() * 1.5) / anger;
  }
}

// How fast can we go without hitting this other vehicle?
function safeSpeedBehind(vehicle, other) {
  const dx = Math.cos(vehicle.angle);
  const dy = Math.sin(vehicle.angle);
  const gapX = other.x - vehicle.x;
  const gapY = other.y - vehicle.y;
  const ahead = gapX * dx + gapY * dy;
  const sideways = Math.abs(-gapX * dy + gapY * dx);
  const sameWay = Math.cos(other.angle - vehicle.angle); // 1 is the same way, -1 is head-on
  if (ahead <= 0 || ahead > 80) return Infinity;
  // Vehicles in the oncoming lane aren't in our way, unless they've moved over or been left there.
  if (other !== player && !other.passing && !other.onFoot && !parked.includes(other) && sameWay < -0.5) return Infinity;

  // A vehicle that's sideways to us blocks more of our lane.
  const turned = Math.abs(Math.sin(other.angle - vehicle.angle));
  const halfAcross = (other.width * Math.abs(sameWay) + other.length * turned) / 2;
  if (sideways > vehicle.width / 2 + halfAcross + 0.3) return Infinity;

  const halfAlong = (other.length * Math.abs(sameWay) + other.width * turned) / 2;
  const space = ahead - vehicle.length / 2 - halfAlong - 2.5;
  if (space <= 0) return 0;
  const otherSpeed = Math.max(0, other.speed * sameWay);
  return Math.sqrt(otherSpeed * otherSpeed + 2 * 4 * space);
}

// How fast can we go and still stop at the next red light?
function safeSpeedForLights(vehicle, i) {
  const path = vehicle.path;
  let speed = Infinity;
  for (let k = i; k < path.length - 1; k++) {
    const line = path[k].step.stop;
    if (!line) continue;
    const lineAt = path[k].at + (path[k + 1].at - path[k].at) * line.share;
    const distance = lineAt - vehicle.along - vehicle.length * 0.2 - 1; // from the front bumper
    const color = lightColor(line);
    if (color === "green") continue;
    if (distance < -2 || (distance < 0 && vehicle.speed > 1)) continue; // We're already past it.
    // On yellow, keep going if it's too late to stop comfortably.
    if (color === "yellow" && distance < (vehicle.speed * vehicle.speed) / (2 * 5)) continue;
    speed = Math.min(speed, Math.sqrt(2 * 4 * Math.max(0, distance)));
  }
  return speed;
}

// If the other vehicle is ahead on our own route and in our lane, how much space is between us?
// Measuring along the route works on curves too. The answer is null if it isn't on our route.
function spaceOnRoute(vehicle, other) {
  const theirs = other.path[other.stepIndex];
  for (let k = vehicle.stepIndex; k < vehicle.path.length; k++) {
    const mine = vehicle.path[k];
    if (mine.step.road !== theirs.step.road || mine.step.from !== theirs.step.from) continue;
    if (mine.step.to !== theirs.step.to) continue;
    const road = mine.step.road;
    if (laneOffset(road, vehicle.lane) !== laneOffset(road, other.lane)) return null;
    const ahead = mine.at + (other.along - theirs.at) - vehicle.along;
    // "along" is at the front wheels, so allow for the bumpers.
    if (ahead > 0) return ahead - other.length * 0.8 - vehicle.length * 0.2;
  }
  return null;
}

// Will we meet a crossing or merging vehicle soon? If so, should we be the one to wait?
function mustGiveWay(vehicle, other) {
  const sameWay = Math.cos(other.angle - vehicle.angle);
  if (sameWay > 0.98 || sameWay < -0.7) return false; // side by side, or in the oncoming lane
  const myRoad = vehicle.road.w;
  const otherRoad = other.road.w;
  // The bigger road goes first. If they are the same size, the newer vehicle goes first.
  if (myRoad > otherRoad) return false;
  if (myRoad === otherRoad && vehicle.id > other.id) return false;
  for (const seconds of [0.5, 1, 1.5, 2]) {
    const x = vehicle.x + Math.cos(vehicle.angle) * Math.max(vehicle.speed, 4) * seconds;
    const y = vehicle.y + Math.sin(vehicle.angle) * Math.max(vehicle.speed, 4) * seconds;
    const otherX = other.x + Math.cos(other.angle) * other.speed * seconds;
    const otherY = other.y + Math.sin(other.angle) * other.speed * seconds;
    if (Math.hypot(x - otherX, y - otherY) < (vehicle.length + other.length) / 2) return true;
  }
  return false;
}

// ---------- Driving ----------

let nextId = 1;

function driveVehicle(vehicle, time) {
  const path = vehicle.path;
  let i = 0;
  while (i < path.length - 2 && path[i + 1].at < vehicle.along) i++;
  vehicle.road = path[i].step.road;
  vehicle.stepIndex = i;

  // Start with the speed limit, then slow down for corners.
  let speed = (vehicle.road.kmh / 3.6) * vehicle.mood;
  for (let k = i + 1; k < path.length - 1; k++) {
    const before = path[k - 1].step;
    const after = path[k].step;
    const straightness = before.dx * after.dx + before.dy * after.dy;
    if (straightness < 0.95) {
      const cornerSpeed = straightness > 0.75 ? 9 : straightness > -0.8 ? 5 : 2.5;
      const distance = Math.max(0, path[k].at - vehicle.along - 4);
      speed = Math.min(speed, Math.sqrt(cornerSpeed * cornerSpeed + 2 * 3 * distance));
    }
  }

  speed = Math.min(speed, safeSpeedForLights(vehicle, i), safeSpeedForWalkers(vehicle)); // crosswalks.js

  // Slow down for the player and for other traffic.
  if (splashTime <= 0) speed = Math.min(speed, safeSpeedBehind(vehicle, player));
  speed = passParked(vehicle, speed, time);
  speed = driveTaxi(vehicle, speed, time); // taxis.js
  for (const block of concrete) speed = Math.min(speed, safeSpeedBehind(vehicle, block)); // barriers.js
  for (const person of everyoneOnFoot().concat(patients)) {
    if (person.onStreet !== false) speed = Math.min(speed, safeSpeedBehind(vehicle, person));
  }
  let jammed = false;
  for (const other of traffic) {
    if (other === vehicle || !other.road) continue;
    const space = spaceOnRoute(vehicle, other);
    if (space !== null) {
      // They're ahead of us in our lane, so always wait in line.
      const stopGap = Math.max(0, space - 2);
      speed = Math.min(speed, stopGap === 0 ? 0 : Math.sqrt(other.speed * other.speed + 2 * 4 * stopGap));
    } else if (spaceOnRoute(other, vehicle) === null) {
      // They're not behind us either, so they must be crossing or merging.
      const behindSpeed = safeSpeedBehind(vehicle, other);
      const crossingSpeed = mustGiveWay(vehicle, other) ? 0 : behindSpeed;
      if (crossingSpeed < 0.5) jammed = true;
      if (vehicle.pushing <= 0) speed = Math.min(speed, crossingSpeed);
    }
  }

  // If crossing vehicles are all waiting for each other, one creeps forward to clear the jam.
  if (vehicle.pushing > 0) {
    vehicle.pushing -= time;
    speed = Math.min(speed, 4);
  } else {
    vehicle.waiting = jammed && vehicle.speed < 0.5 ? vehicle.waiting + time : 0;
    if (vehicle.waiting > 3 + (vehicle.id % 5)) {
      vehicle.waiting = 0;
      vehicle.pushing = 4;
    }
  }

  // Pull over for a siren.
  speed = makeWay(vehicle, speed, time);

  vehicle.honkWait = Math.max(0, vehicle.honkWait - time);
  vehicle.ramWait = Math.max(0, vehicle.ramWait - time);

  // Sit still for a moment after being hit.
  if (vehicle.stunned > 0) {
    vehicle.stunned -= time;
    speed = 0;
  }

  vehicle.braking = speed < vehicle.speed - 0.5 || vehicle.speed < 0.3;
  vehicle.speed = moveToward(vehicle.speed, speed, (speed < vehicle.speed ? 9 : 3) * time);

  // Move, but stop if that would mean driving into the player or a vehicle they left behind.
  const { x, y, angle, frontX, frontY, along } = vehicle;
  const canHit = parked.filter((other) => !other.spot && !vehiclesTouch(vehicle, other));
  const wasInConcrete = touchesConcrete(vehicle);
  vehicle.along += vehicle.speed * time;
  planAhead(vehicle);
  placeVehicle(vehicle);
  if (splashTime <= 0 && vehiclesTouch(vehicle, player)) {
    Object.assign(vehicle, { x, y, angle, frontX, frontY, along, speed: 0 });
    honk(vehicle);
  } else if (!wasInConcrete && touchesConcrete(vehicle)) {
    Object.assign(vehicle, { x, y, angle, frontX, frontY, along, speed: 0 });
  } else if (canHit.some((other) => vehiclesTouch(vehicle, other))) {
    // After a long wait, squeeze through anyway, so the road doesn't stay blocked forever.
    vehicle.squeezeWait = (vehicle.squeezeWait || 0) + time;
    if (vehicle.squeezeWait < SQUEEZE_PATIENCE) {
      Object.assign(vehicle, { x, y, angle, frontX, frontY, along, speed: 0 });
    } else {
      vehicle.squeezeWait = 0;
    }
  } else {
    returnToLane(vehicle, time); // ramming.js
  }
}

// game.js calls this about 60 times a second.
function updateTraffic(time) {
  traffic = traffic.filter(function (vehicle) {
    const finished = vehicle.ending && vehicle.along >= vehicle.planned;
    return !finished && distanceOffScreen(vehicle.x, vehicle.y) < 90;
  });

  const tries = fillView ? 300 : 6;
  const most = Math.round(TRAFFIC_COUNT * crowdSize()); // fewer at night (daynight.js)
  for (let i = 0; i < tries && traffic.length < most; i++) {
    tryToAddVehicle();
  }
  fillView = false;

  for (const vehicle of traffic) {
    if (!vehicle.id) {
      vehicle.id = nextId;
      nextId = nextId + 1;
    }
    driveVehicle(vehicle, time);
  }
  honkAtBumps();
  honkAtPlayer(time);
}

// ---------- Drawing ----------

function drawTraffic() {
  for (const vehicle of traffic) {
    if (distanceOffScreen(vehicle.x, vehicle.y) > 6) continue; // Skip what you can't see.
    drawVehicle(vehicle);
  }
}

// Draw a car or truck. If it has a type, it's a first responder.
function drawVehicle(vehicle) {
  if (vehicle.isWreck) {
    drawWreck(vehicle);
    return;
  }
  if (vehicle.type) {
    drawResponder(vehicle);
    drawDamage(vehicle); // damage.js
    return;
  }
  const l = vehicle.length;
  const w = vehicle.width;
  pen.save();
  pen.translate(vehicle.x, vehicle.y);
  pen.rotate(vehicle.angle);
  if (vehicle.kind) {
    vehicle.kind.draw(l, w, vehicle.color, vehicle); // trucks.js and taxis.js
  } else {
    pen.fillStyle = vehicle.color;
    pen.fillRect(-l / 2, -w / 2, l, w);
    pen.fillStyle = "#1c2830"; // windows
    pen.fillRect(l * 0.12, -w * 0.4, l * 0.16, w * 0.8);
    pen.fillRect(-l * 0.36, -w * 0.4, l * 0.1, w * 0.8);
  }
  pen.fillStyle = "#fff3b0"; // headlights
  pen.fillRect(l / 2 - 0.25, -w / 2 + 0.1, 0.25, 0.45);
  pen.fillRect(l / 2 - 0.25, w / 2 - 0.55, 0.25, 0.45);
  pen.fillStyle = vehicle.braking ? "#ff2a1f" : "#7d1712"; // brake lights
  pen.fillRect(-l / 2, -w / 2 + 0.1, 0.3, 0.5);
  pen.fillRect(-l / 2, w / 2 - 0.6, 0.3, 0.5);
  pen.restore();
  drawDamage(vehicle);
}
