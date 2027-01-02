// This file lets the police block the road ahead of you during a chase.
// They guess where you're heading, then park across the road before you get there.

// ---------- Settings: change these numbers and see what happens! ----------

const ROADBLOCK_STARS = 2;    // how many stars you need before the police block roads (6 turns them off)
const ROADBLOCK_EVERY = 12;   // seconds between roadblocks
const ROADBLOCK_CARS = 3;     // the most police cars in one (narrow roads need fewer)
const ROADBLOCK_TIME = 15;    // seconds they wait for you before they give up and chase you

let roadblock = null; // the roadblock on the road now, or null if there isn't one
let nextRoadblockIn = ROADBLOCK_EVERY / 2;

// Is this police car parked across the road, waiting for you?
function isBlocking(responder) {
  return roadblock !== null && roadblock.cars.includes(responder);
}

// ---------- Choosing a place ----------

// Follow the road the player is on, going as straight as possible, until we find a good place
// that's just off the screen. The answer is null if there isn't one.
function findPlaceToBlock() {
  const start = findNearestRoad(player, 12);
  if (!start) return null;
  let step = makeStep(start.road, start.i, start.i + 1);
  let to = start.i + 1;
  const facing = Math.cos(player.angle) * step.dx + Math.sin(player.angle) * step.dy;
  if (Math.abs(facing) < 0.7) return null; // The player is turning, so we can't tell where they're going.
  if (facing < 0) {
    step = makeStep(start.road, start.i + 1, start.i);
    to = start.i;
  }

  let x = start.x;
  let y = start.y;
  let travelled = 0;
  while (travelled < 220) {
    const length = Math.hypot(step.endX - x, step.endY - y);
    for (let d = 4; d < length - 4; d += 4) {
      const place = { x: x + step.dx * d, y: y + step.dy * d };
      if (distanceOffScreen(place.x, place.y) < 12) continue;
      const spots = parkAcross(step, place);
      if (!spots) continue;
      const barrier = wantedLevel >= CONCRETE_STARS ? planBarrier(step, place) : undefined; // barriers.js
      if (barrier === null) continue; // Something is in the way of the concrete.
      return { x: place.x, y: place.y, dx: step.dx, dy: step.dy, spots, barrier };
    }
    travelled += length;
    x = step.endX;
    y = step.endY;

    // Which road goes the straightest from here?
    let best = null;
    let bestStraight = 0.6;
    for (const { road, i } of junctions.get(pointName(step.road, to))) {
      if (!road.kmh) continue;
      for (const next of [i - 1, i + 1]) {
        if (next < 0 || next > road.p.length / 2 - 1) continue;
        const option = makeStep(road, i, next);
        const straight = option.dx * step.dx + option.dy * step.dy;
        if (straight > bestStraight) {
          bestStraight = straight;
          best = { step: option, to: next };
        }
      }
    }
    if (best === null) return null;
    step = best.step;
    to = best.to;
  }
  return null;
}

// Where would each police car park to fill this road from side to side?
// The answer is null if something is in the way.
function parkAcross(step, place) {
  const count = Math.max(1, Math.min(ROADBLOCK_CARS, Math.round(step.road.w / 5.5)));
  const type = RESPONDER_TYPES[0];
  const spots = [];
  for (let i = 0; i < count; i++) {
    const side = (i - (count - 1) / 2) * 5.4; // metres to the right of the road's middle
    const spot = {
      x: place.x - step.dy * side,
      y: place.y + step.dx * side,
      angle: Math.atan2(step.dy, step.dx) + Math.PI / 2,
      length: type.length,
      width: type.width,
    };
    const roomy = { ...spot, length: spot.length + 2, width: spot.width + 4 };
    if (hasCrashed(spot) || isDeepWater(spot.x, spot.y)) return null;
    if (allVehicles().some((vehicle) => vehiclesTouch(roomy, vehicle))) return null;
    spots.push(spot);
  }
  return spots;
}

// ---------- Setting up and ending a roadblock ----------

function setUpRoadblock() {
  const place = findPlaceToBlock();
  if (place === null) return false;

  // Use police cars you can't see. If there aren't enough, call more.
  const unseen = responders.filter(function (responder) {
    return isPoliceChaser(responder) && !responder.empty && distanceOffScreen(responder.x, responder.y) > 12;
  });
  const cars = [];
  for (const spot of place.spots) {
    let police = unseen.pop();
    if (!police) {
      police = newResponder(RESPONDER_TYPES[0], spot.x, spot.y, spot.angle);
      responders.push(police);
      if (backupsToSend > 0) backupsToSend = backupsToSend - 1;
    }
    joinChase(police, [{ x: player.x, y: player.y }]);
    Object.assign(police, { x: spot.x, y: spot.y, angle: spot.angle, speed: 0, stunned: 0, lostTime: 0 });
    police.frontX = police.x + Math.cos(police.angle) * police.length * 0.3;
    police.frontY = police.y + Math.sin(police.angle) * police.length * 0.3;
    cars.push(police);
  }
  roadblock = { x: place.x, y: place.y, dx: place.dx, dy: place.dy, cars, time: ROADBLOCK_TIME, closest: Infinity };
  if (place.barrier) addBarrier(place.barrier);
  return true;
}

// The police in the roadblock start chasing you.
function endRoadblock() {
  const cars = roadblock.cars.filter((police) => responders.includes(police) && isChaser(police));
  roadblock = null;
  nextRoadblockIn = ROADBLOCK_EVERY;
  for (const police of cars) {
    const place = knownPlace(); // hiding.js
    joinChase(police, findRoute(police, place, false) || [{ x: place.x, y: place.y }]);
  }

  // If that's too many police cars for your stars, the farthest ones go home.
  const chasers = responders.filter(isPoliceChaser).sort(function (a, b) {
    return Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y);
  });
  for (const police of chasers.slice(carsForStars(wantedLevel))) {
    if (police.empty) continue; // It has to wait for its officer.
    police.leaving = true;
    police.age = LONGEST_TRIP;
  }
}

// ---------- Every moment ----------

// chase.js calls this about 60 times a second during a chase.
function updateRoadblock(time) {
  if (roadblock === null) {
    nextRoadblockIn -= time;
    if (nextRoadblockIn > 0 || wantedLevel < ROADBLOCK_STARS || isHidden()) return;
    if (player.onFoot || player.isBoat || player.speed < 10 || splashTime > 0) return;
    if (!setUpRoadblock()) nextRoadblockIn = 1; // Try again soon.
    return;
  }

  roadblock.time -= time;
  if (isHidden()) {
    if (roadblock.time <= 0) endRoadblock(); // They join the search.
    return;
  }
  const gapX = player.x - roadblock.x;
  const gapY = player.y - roadblock.y;
  const distance = Math.hypot(gapX, gapY);
  roadblock.closest = Math.min(roadblock.closest, distance);
  const gotPast = gapX * roadblock.dx + gapY * roadblock.dy > 4;
  const turnedAway = distance > roadblock.closest + 30;
  if (gotPast || turnedAway || player.onFoot || player.isBoat || roadblock.time <= 0) endRoadblock();
}
