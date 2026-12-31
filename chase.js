// This file runs the police chase. If you bump into a police car, it comes after you!

// ---------- Settings: change these numbers and see what happens! ----------

const CHASE_TIME = 30;        // how many seconds the police chase you
const CHASE_SPEED = 58;       // metres per second (your own top speed is TOP_SPEED in game.js)
const CHASE_OFF_ROAD = 11;    // how fast the police car goes on grass
const CHASE_GAP = 8;          // how close it gets, in metres (from the middle of each car)

const chaseBox = document.getElementById("chase");

// ---------- Bumping into a first responder ----------

// game.js calls this when the player drives into one.
function bumpResponder() {
  honk(responder);
  if (responder.type.name === "police") {
    startChase();
  } else {
    responder.bumped = 3; // Ambulances and fire trucks have somewhere to be, so they push past.
  }
}

function startChase() {
  // Bumps during a chase don't make it longer. Afterward, they leave you alone for 5 seconds.
  if (responder.calm > 0) return;
  responder.calm = CHASE_TIME + 5;
  responder.trail = [{ x: car.x, y: car.y }]; // where the player has driven, like footprints
  responder.stunned = 1; // a short head start for the player
  responder.stuck = 0;
  responder.backingUp = 0;
  responder.makeRoom = -1; // -1 is backward and 1 is forward
  responder.chaseTime = CHASE_TIME;
}

// Slide the player's car sideways, out of a first responder's way.
// The answer is false if there's no room.
function shovePlayer() {
  const before = { x: car.x, y: car.y };
  const rightX = -Math.sin(responder.angle);
  const rightY = Math.cos(responder.angle);
  const side = (car.x - responder.x) * rightX + (car.y - responder.y) * rightY >= 0 ? 1 : -1;
  for (const direction of [side, -side]) {
    for (let distance = 0.25; distance <= 2.5; distance += 0.25) {
      car.x = before.x + rightX * direction * distance;
      car.y = before.y + rightY * direction * distance;
      const hitsSomething = hasCrashed(car) || isDeepWater(car.x, car.y) || traffic.some(function (vehicle) {
        return vehiclesTouch(vehicle, car);
      });
      if (hitsSomething) break;
      if (!vehiclesTouch(responder, car)) return true;
    }
  }
  Object.assign(car, before);
  return false;
}

// ---------- Choosing where to go ----------

function isDeepWater(x, y) {
  return !findRoad(x, y) && !isOnPier(x, y) && isWater(x, y);
}

// Can the police car drive straight to this place without hitting a building or water?
function isClearTo(place, buildings) {
  const gapX = place.x - responder.x;
  const gapY = place.y - responder.y;
  const distance = Math.hypot(gapX, gapY);
  for (let d = 3; d < distance; d += 3) {
    const x = responder.x + (gapX / distance) * d;
    const y = responder.y + (gapY / distance) * d;
    if (isInsideAny(buildings, x, y) || isDeepWater(x, y)) return false;
  }
  return true;
}

// Follow the player's trail. Wherever the player could drive, the police can too.
function chooseChaseTarget(buildings) {
  const trail = responder.trail;
  const last = trail[trail.length - 1];
  if (splashTime <= 0 && Math.hypot(car.x - last.x, car.y - last.y) > 3) {
    trail.push({ x: car.x, y: car.y });
  }

  // Forget the part of the trail we've already passed.
  let nearest = 0;
  let nearestDistance = Infinity;
  for (let i = 0; i < Math.min(trail.length, 15); i++) {
    const distance = Math.hypot(trail[i].x - responder.x, trail[i].y - responder.y);
    if (distance < nearestDistance) {
      nearest = i;
      nearestDistance = distance;
    }
  }
  trail.splice(0, nearest);

  // Close to the player? Then drive right at them.
  const playerDistance = Math.hypot(car.x - responder.x, car.y - responder.y);
  if (splashTime <= 0 && playerDistance < 40 && isClearTo(car, buildings)) return car;

  // Otherwise, aim for a place a little way along the trail.
  const lookAhead = Math.max(8, responder.speed * 0.5);
  return trail.find(function (place) {
    return Math.hypot(place.x - responder.x, place.y - responder.y) > lookAhead;
  }) || trail[trail.length - 1];
}

// When the chase is over, find the nearest road and get back on it.
// The answer is a place to aim for, or null once the car is on its way again.
function returnToRoad() {
  let best = null;
  for (const road of MAP.roads) {
    if (!road.kmh) continue;
    if (road.left > responder.x + 100 || road.right < responder.x - 100) continue;
    if (road.top > responder.y + 100 || road.bottom < responder.y - 100) continue;
    for (let i = 0; i < road.p.length / 2 - 1; i++) {
      let step = makeStep(road, i, i + 1);
      const facing = Math.cos(responder.angle) * step.dx + Math.sin(responder.angle) * step.dy;
      if (facing < 0 && !road.one) step = makeStep(road, i + 1, i);
      const length = Math.hypot(step.endX - step.x, step.endY - step.y);
      const gapX = responder.frontX - step.x;
      const gapY = responder.frontY - step.y;
      const along = Math.max(0, Math.min(length, gapX * step.dx + gapY * step.dy));
      const distance = Math.hypot(gapX - step.dx * along, gapY - step.dy * along);
      if (!best || distance < best.distance) {
        best = { step, along, distance, side: -gapX * step.dy + gapY * step.dx, facing: road.one ? facing : Math.abs(facing) };
      }
    }
  }
  if (!best) return responder.trail[0];

  const { step, along } = best;
  if (best.distance < step.road.w / 2 && best.facing > 0.7) {
    // We're on the road and facing the right way, so go back to following a route.
    responder.trail = null;
    responder.path = [{ x: step.x, y: step.y, step: step, at: 0 }];
    responder.along = along;
    responder.planned = 0;
    responder.stepIndex = 0;
    responder.shift = best.side;
    responder.visited = new Set();
    responder.ending = false;
    planAhead(responder);
    return null;
  }
  return { x: step.x + step.dx * (along + 12), y: step.y + step.dy * (along + 12) };
}

// ---------- Driving the police car ----------

// The difference between two directions, from -PI to PI.
function turnBetween(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

// Look along a direction. How many metres can we go before we hit something?
function clearDistance(angle, reach, buildings, vehicles) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let d = 2; d <= reach; d += 2) {
    const x = responder.x + cos * d;
    const y = responder.y + sin * d;
    const ghost = { x, y, angle, length: responder.length, width: responder.width + 0.4 };
    if (vehicles.some((vehicle) => vehiclesTouch(ghost, vehicle))) return d - 2;
    for (const side of [-1.2, 1.2]) {
      if (isInsideAny(buildings, x - sin * side, y + cos * side)) return d - 2;
    }
    if (d % 6 === 0 && isDeepWater(x, y)) return d - 2;
  }
  return reach;
}

function driveChase(time) {
  responder.chaseTime -= time;
  responder.stunned = Math.max(0, responder.stunned - time);

  // Only check the things close to the police car.
  const buildings = near.buildings.filter(function (b) {
    return b.right > responder.x - 45 && b.left < responder.x + 45 && b.bottom > responder.y - 45 && b.top < responder.y + 45;
  });
  // If other vehicles have boxed it in for a while, let it squeeze past them.
  const vehicles = responder.stuck > 3 ? [] : traffic.filter(function (vehicle) {
    return Math.hypot(vehicle.x - responder.x, vehicle.y - responder.y) < 45 && !vehiclesTouch(vehicle, responder);
  });
  // The nearby lists are made around the player. Far away from there, just trust the trail.
  const canCheck = Math.hypot(responder.x - car.x, responder.y - car.y) < 180;

  const target = responder.chaseTime > 0 ? chooseChaseTarget(buildings) : returnToRoad();
  if (target === null) return;
  const gapX = target.x - responder.x;
  const gapY = target.y - responder.y;
  const distance = Math.hypot(gapX, gapY);
  const wanted = Math.atan2(gapY, gapX);

  // Try the direction we want, then others on each side, and pick the best one.
  let direction = wanted;
  const reach = Math.min(distance, Math.max(8, responder.speed * 0.8));
  let space = reach;
  if (canCheck) {
    let bestScore = -Infinity;
    for (const turn of [0, 0.15, -0.15, 0.35, -0.35, 0.7, -0.7, 1.2, -1.2]) {
      const clear = clearDistance(wanted + turn, reach, buildings, vehicles);
      const score = clear / reach - Math.abs(turn) * 0.4;
      if (score > bestScore) {
        bestScore = score;
        direction = wanted + turn;
        space = clear;
      }
      if (turn === 0 && clear >= reach) break; // Nothing in the way!
    }
  }

  // Go fast, but slow down for sharp turns, grass, and things in the way.
  let turn = turnBetween(responder.angle, direction);
  let speed = responder.chaseTime > 0 ? CHASE_SPEED : 15;
  speed = Math.min(speed, Math.max(6, 9 / Math.max(0.01, Math.abs(turn))));
  if (canCheck && !findRoad(responder.x, responder.y)) speed = Math.min(speed, CHASE_OFF_ROAD);
  if (space < reach) speed = Math.min(speed, Math.sqrt(9 + 2 * 14 * space));
  if (target === car) {
    // Stay right behind the player instead of ramming them.
    const playerSpeed = Math.max(0, (Math.cos(car.angle) * gapX + Math.sin(car.angle) * gapY) / distance * car.speed);
    const extra = distance - CHASE_GAP;
    const chaseSpeed = extra > 0 ? Math.sqrt(playerSpeed * playerSpeed + 2 * 14 * extra) : playerSpeed + extra * 3;
    speed = Math.min(speed, Math.max(-4, chaseSpeed)); // Back off a little if it's too close.
  } else if (distance < 3) {
    speed = 0; // We're at the end of the trail.
  }
  if (target === car && distance < 6) {
    // It's touching distance, so make room for the player: straight back, or forward if that's blocked.
    turn = 0;
    speed = 4 * responder.makeRoom;
  }
  const wantsToMove = speed > 1;
  if (responder.stunned > 0) speed = 0;

  // If it's stuck, back up for a moment and try again.
  if (responder.backingUp > 0) {
    responder.backingUp -= time;
    speed = -5;
  }
  responder.speed = moveToward(responder.speed, speed, (speed < responder.speed ? 26 : 14) * time);

  const before = { x: responder.x, y: responder.y, angle: responder.angle };
  const grip = Math.max(-1, Math.min(1, responder.speed / 8));
  const mostTurn = 3 * Math.abs(grip) * time;
  responder.angle += Math.max(-mostTurn, Math.min(mostTurn, turn));
  responder.x += Math.cos(responder.angle) * responder.speed * time;
  responder.y += Math.sin(responder.angle) * responder.speed * time;

  // Never drive into the player, a building, the water or another vehicle.
  const hitsPlayer = splashTime <= 0 && vehiclesTouch(responder, car);
  const hitsOther = canCheck && (hasCrashed(responder) || isDeepWater(responder.x, responder.y) ||
    vehicles.some((vehicle) => vehiclesTouch(vehicle, responder)));
  if (hitsPlayer || hitsOther) {
    Object.assign(responder, before);
    if (target === car && distance < 6) responder.makeRoom = -responder.makeRoom;
    responder.speed = hitsPlayer && !hitsOther ? Math.min(responder.speed, Math.abs(car.speed)) : 0;
  }

  const moved = Math.hypot(responder.x - before.x, responder.y - before.y) > 0.5 * time;
  if (responder.stunned <= 0 && wantsToMove && !moved) {
    responder.stuck += time;
    if (hitsOther && responder.backingUp <= 0) responder.backingUp = 0.8;
    else if (hitsOther) responder.backingUp = 0;
  } else {
    responder.stuck = Math.max(0, responder.stuck - time * 0.3);
  }

  // Keep the front wheels in the right place, for when it goes back to following a route.
  responder.frontX = responder.x + Math.cos(responder.angle) * responder.length * 0.3;
  responder.frontY = responder.y + Math.sin(responder.angle) * responder.length * 0.3;
}

// ---------- The countdown on the screen ----------

function isChasing() {
  return responder !== null && Boolean(responder.trail) && responder.chaseTime > 0;
}

function showChase() {
  const chasing = isChasing();
  chaseBox.hidden = !chasing;
  if (chasing) chaseBox.textContent = "Police chase! " + Math.ceil(responder.chaseTime);
}
