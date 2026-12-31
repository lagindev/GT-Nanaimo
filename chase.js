// This file runs the police chases and the wanted level.
// Bump into a police car, or ram too many other cars, and the police come after you!

// ---------- Settings: change these numbers and see what happens! ----------

const CHASE_TIME = 30;        // how many seconds the police chase you
const CHASE_SPEED = 58;       // metres per second (your own top speed is TOP_SPEED in game.js)
const CHASE_OFF_ROAD = 11;    // how fast the police car goes on grass
const CHASE_GAP = 8;          // how close it gets, in metres (from the middle of each car)
const MAX_WANTED = 5;         // the most stars you can get (each star is one police car)
const STAR_SPEED = 5;         // how fast you must hit a police car to earn another star (5 is 18 km/h)
const CARS_PER_STAR = 3;      // how many cars you can ram before you earn a star
const RAM_SPEED = 3;          // bumps slower than this don't count (3 is about 11 km/h)
const RAM_MEMORY = 60;        // seconds of careful driving before your rammed cars are forgotten
const BACKUP_DELAY = 2;       // seconds before another police car sets out
const BUSTED_DISTANCE = 10;   // the police can catch you from this close, in metres
const BUSTED_SPEED = 3;       // if you're slower than this (3 is about 11 km/h), they can catch you
const BUSTED_AFTER = 2.5;     // how many seconds you can be that slow before you're busted
const BUSTED_SCREEN_TIME = 4; // how long the "BUSTED!" screen stays up

const chaseBox = document.getElementById("chase");

let wantedLevel = 0;    // how many stars you have, and how many police cars are after you
let chaseTime = 0;      // seconds left in the chase
let backupsToSend = 0;  // police cars that haven't arrived yet
let nextBackupIn = 0;
let nextStarIn = 0;     // so one long scrape doesn't earn lots of stars
let calmTime = 0;       // after a chase, the police leave you alone for a few seconds
let carsRammed = 0;     // cars rammed since your last star
let sinceLastRam = 0;   // seconds since you last rammed a car
let caughtTime = 0;     // how long the player has been stopped near the police
let grabTime = 0;       // how long an officer has been close enough to grab the player
let bustedTime = 0;     // counts down while the "BUSTED!" screen is up

function isChasing() {
  return chaseTime > 0;
}

// Is this police car after the player? The answer is false if it's on its way home.
function isChaser(responder) {
  return responder.trail !== null && !responder.leaving && !responder.scene;
}

// ---------- Bumping into a first responder ----------

// game.js calls this when the player drives into one.
function bumpResponder(responder) {
  honk(responder);
  if (responder.type.name !== "police") {
    responder.bumped = 3; // Ambulances and fire trucks have somewhere to be, so they push past.
  } else if (!isChasing()) {
    startChase(responder);
  } else if (Math.abs(player.speed) > STAR_SPEED && nextStarIn <= 0 && wantedLevel < MAX_WANTED) {
    addStar();
    if (!isChaser(responder)) {
      // This one wasn't chasing you yet, so it joins in instead of calling another car.
      joinChase(responder, [{ x: player.x, y: player.y }]);
      backupsToSend = backupsToSend - 1;
    }
  }
}

// game.js calls this when the player drives into a car or truck.
function ramVehicle(vehicle) {
  // Pushing against the same car only counts once, until you've left it alone for 3 seconds.
  const isNewHit = vehicle.ramWait <= 0;
  vehicle.ramWait = 3;
  if (!isNewHit || Math.abs(player.speed) < RAM_SPEED) return;

  carsRammed = carsRammed + 1;
  sinceLastRam = 0;
  if (isChasing()) chaseTime = CHASE_TIME; // The countdown only runs out if you stop ramming cars.
  if (carsRammed >= CARS_PER_STAR) {
    carsRammed = 0;
    if (wantedLevel < MAX_WANTED) addStar();
  }
}

function startChase(police) {
  if (isChasing() || calmTime > 0) return;
  wantedLevel = 0;
  backupsToSend = -1; // The first star is for the police car you bumped, so it needs no backup.
  addStar();
  joinChase(police, [{ x: player.x, y: player.y }]);
  police.stunned = 1; // a short head start for the player
}

// Each new star calls one more police car, and starts the countdown again.
function addStar() {
  wantedLevel = wantedLevel + 1;
  if (backupsToSend <= 0) nextBackupIn = BACKUP_DELAY; // If one is already on its way, don't delay it.
  backupsToSend = backupsToSend + 1;
  nextStarIn = 3;
  chaseTime = CHASE_TIME;
}

// Taking a police car, or squishing someone, means the most stars there are right away!
function wantedToMax() {
  wantedLevel = MAX_WANTED;
  chaseTime = CHASE_TIME;
  calmTime = 0;
  nextStarIn = 3;
  nextBackupIn = BACKUP_DELAY;
  backupsToSend = MAX_WANTED - responders.filter(isChaser).length;
}

// "trail" is a list of places to follow, ending at the player.
function joinChase(police, trail) {
  police.trail = trail;
  police.leaving = false;
  police.fade = 1;
  police.stuck = 0;
  police.backingUp = 0;
  police.makeRoom = -1; // -1 is backward and 1 is forward
}

// Forget about the chase, such as when the player starts again somewhere else.
function stopChase() {
  wantedLevel = 0;
  chaseTime = 0;
  backupsToSend = 0;
  calmTime = 0;
  carsRammed = 0;
  caughtTime = 0;
  grabTime = 0;
  bustedTime = 0;
}

// Slide the player's car sideways, out of a first responder's way.
// The answer is false if there's no room.
function shovePlayer(responder) {
  const before = { x: player.x, y: player.y };
  const rightX = -Math.sin(responder.angle);
  const rightY = Math.cos(responder.angle);
  const side = (player.x - responder.x) * rightX + (player.y - responder.y) * rightY >= 0 ? 1 : -1;
  for (const direction of [side, -side]) {
    for (let distance = 0.25; distance <= 2.5; distance += 0.25) {
      player.x = before.x + rightX * direction * distance;
      player.y = before.y + rightY * direction * distance;
      const hitsSomething = hasCrashed(player) || isDeepWater(player.x, player.y) || traffic.concat(parked).some(function (vehicle) {
        return vehiclesTouch(vehicle, player);
      });
      if (hitsSomething) break;
      if (!vehiclesTouch(responder, player)) return true;
    }
  }
  Object.assign(player, before);
  return false;
}

// ---------- Choosing where to go ----------

function isDeepWater(x, y) {
  return !findRoad(x, y) && !isOnPier(x, y) && isWater(x, y);
}

// Can the police car drive straight to this place without hitting a building or water?
function isClearTo(responder, place, buildings) {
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

// Remember where the player has been.
function addToTrail(trail) {
  const last = trail[trail.length - 1];
  if (splashTime <= 0 && Math.hypot(player.x - last.x, player.y - last.y) > 3) {
    trail.push({ x: player.x, y: player.y });
  }
}

// Follow the player's trail. Wherever the player could drive, the police can too.
// Officers on foot (see officers.js) use this too.
function chooseChaseTarget(responder, buildings) {
  const trail = responder.trail;
  addToTrail(trail);
  trimTrail(responder, buildings);

  // Close to the player? Then drive right at them.
  const playerDistance = Math.hypot(player.x - responder.x, player.y - responder.y);
  if (splashTime <= 0 && playerDistance < 40 && isClearTo(responder, player, buildings)) {
    trail.splice(0, trail.length - 1); // We don't need the old trail any more.
    return player;
  }
  return aimAlongTrail(responder);
}

function trimTrail(responder, buildings) {
  const trail = responder.trail;
  // Forget the part of the trail we've already passed. If the player doubled back past us,
  // skip straight to the newest part. Otherwise, use the nearest of the next few places.
  let reached = 0;
  for (let i = trail.length - 1; i > 0 && reached === 0; i--) {
    const distance = Math.hypot(trail[i].x - responder.x, trail[i].y - responder.y);
    if (distance < 6 && isClearTo(responder, trail[i], buildings)) reached = i;
  }
  if (reached === 0) {
    let nearest = Infinity;
    for (let i = 0; i < Math.min(trail.length, 15); i++) {
      const distance = Math.hypot(trail[i].x - responder.x, trail[i].y - responder.y);
      if (distance < nearest) {
        reached = i;
        nearest = distance;
      }
    }
  }
  trail.splice(0, reached);
}

// Aim for a place a little way along the trail.
function aimAlongTrail(responder) {
  const trail = responder.trail;
  const lookAhead = responder.onFoot ? 2.5 : Math.max(8, responder.speed * 0.5);
  return trail.find(function (place) {
    return Math.hypot(place.x - responder.x, place.y - responder.y) > lookAhead;
  }) || trail[trail.length - 1];
}

// When the chase is over, find the nearest road and get back on it.
// The answer is a place to aim for, or null once the car is on its way again.
function returnToRoad(responder) {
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
function clearDistance(responder, angle, reach, buildings, vehicles) {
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

// Several police cars line up instead of all pushing to be closest.
// The answer is 0 for the closest one, 1 for the next, and so on.
function placeInLine(responder) {
  const distance = Math.hypot(responder.x - player.x, responder.y - player.y);
  return responders.filter(function (other) {
    return isChaser(other) && Math.hypot(other.x - player.x, other.y - player.y) < distance;
  }).length;
}

function driveChase(responder, time) {
  if (bustedTime > 0) {
    responder.speed = 0;
    return;
  }
  responder.stunned = Math.max(0, responder.stunned - time);
  if (responder.empty) {
    // The officer is out on foot, so the car waits here.
    responder.speed = 0;
    if (isChaser(responder)) addToTrail(responder.trail);
    return;
  }

  // Only check the things close to the police car.
  const buildings = near.buildings.filter(function (b) {
    return b.right > responder.x - 45 && b.left < responder.x + 45 && b.bottom > responder.y - 45 && b.top < responder.y + 45;
  });
  // If other vehicles have boxed it in for a while, let it squeeze past them.
  const vehicles = responder.stuck > 3 ? [] : allVehicles().filter(function (vehicle) {
    return vehicle !== responder && Math.hypot(vehicle.x - responder.x, vehicle.y - responder.y) < 45 && !vehiclesTouch(vehicle, responder);
  });
  // The nearby lists are made around the player. Far away from there, just trust the trail.
  const canCheck = Math.hypot(responder.x - player.x, responder.y - player.y) < 180;

  let target;
  if (responder.scene) {
    trimTrail(responder, buildings); // An ambulance or fire truck on its way to help (see rescue.js).
    target = aimAlongTrail(responder);
  } else {
    target = isChaser(responder) ? chooseChaseTarget(responder, buildings) : returnToRoad(responder);
  }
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
      const clear = clearDistance(responder, wanted + turn, reach, buildings, vehicles);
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
  let speed = isChaser(responder) ? CHASE_SPEED : 15;
  if (responder.scene) {
    // Hurry, but stop before reaching the patient.
    const left = Math.hypot(responder.scene.x - responder.x, responder.scene.y - responder.y) - responder.scene.gap;
    speed = Math.min(RESPONDER_SPEED, Math.sqrt(2 * 9 * Math.max(0, left)));
  }
  speed = Math.min(speed, Math.max(6, 9 / Math.max(0.01, Math.abs(turn))));
  if (canCheck && !findRoad(responder.x, responder.y)) speed = Math.min(speed, CHASE_OFF_ROAD);
  if (space < reach) speed = Math.min(speed, Math.sqrt(9 + 2 * 14 * space));
  if (target === player) {
    // Stay right behind the player instead of ramming them.
    const playerSpeed = Math.max(0, (Math.cos(player.angle) * gapX + Math.sin(player.angle) * gapY) / distance * player.speed);
    const extra = distance - CHASE_GAP - placeInLine(responder) * 6;
    const chaseSpeed = extra > 0 ? Math.sqrt(playerSpeed * playerSpeed + 2 * 14 * extra) : playerSpeed + extra * 3;
    speed = Math.min(speed, Math.max(-4, chaseSpeed)); // Back off a little if it's too close.
  } else if (distance < 3) {
    speed = 0; // We're at the end of the trail.
  }
  if (target === player && distance < 6) {
    // It's touching distance, so make room for the player: straight back, or forward if that's blocked.
    turn = 0;
    speed = 4 * responder.makeRoom;
  }
  const wantsToMove = speed > 1;
  if (responder.stunned > 0 || wantsOut(responder)) speed = 0;

  // If it's stuck, back up for a moment and try again.
  if (responder.backingUp > 0 && !wantsOut(responder)) {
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
  const hitsPlayer = splashTime <= 0 && vehiclesTouch(responder, player);
  const hitsOther = canCheck && (hasCrashed(responder) || isDeepWater(responder.x, responder.y) ||
    vehicles.some((vehicle) => vehiclesTouch(vehicle, responder)));
  if (hitsPlayer || hitsOther) {
    Object.assign(responder, before);
    if (target === player && distance < 6) responder.makeRoom = -responder.makeRoom;
    responder.speed = hitsPlayer && !hitsOther ? Math.min(responder.speed, Math.abs(player.speed)) : 0;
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

// ---------- Calling for backup ----------

// Find a way to reach a place, starting just off the screen. "reach" is how far it can be from a road.
// We search outward from the place, one road at a time, always going to the closest place next.
// The answer is a list of points to follow, or null if there's no way there.
function findWayTo(target, reach) {
  // Which piece of road is closest?
  let start = null;
  for (const road of near.roads) {
    if (!road.kmh) continue;
    for (let i = 0; i < road.p.length / 2 - 1; i++) {
      const step = makeStep(road, i, i + 1);
      const length = Math.hypot(step.endX - step.x, step.endY - step.y);
      const along = Math.max(0, Math.min(length, (target.x - step.x) * step.dx + (target.y - step.y) * step.dy));
      const x = step.x + step.dx * along;
      const y = step.y + step.dy * along;
      const distance = Math.hypot(target.x - x, target.y - y);
      if (distance < reach && (!start || distance < start.distance)) start = { road, i, x, y, distance };
    }
  }
  if (!start) return null;

  // Each place remembers which place comes next on the way to the player.
  const goal = { x: start.x, y: start.y, far: 0, next: null };
  const toVisit = [];
  function look(road, i, next) {
    const x = road.p[i * 2];
    const y = road.p[i * 2 + 1];
    toVisit.push({ x, y, name: pointName(road, i), far: next.far + Math.hypot(x - next.x, y - next.y), next });
  }
  look(start.road, start.i, goal);
  if (!start.road.one) look(start.road, start.i + 1, goal);

  const done = new Set();
  const starts = []; // good places for a police car to appear
  while (toVisit.length > 0) {
    let closest = 0;
    for (let i = 1; i < toVisit.length; i++) {
      if (toVisit[i].far < toVisit[closest].far) closest = i;
    }
    const place = toVisit.splice(closest, 1)[0];
    if (done.has(place.name)) continue;
    done.add(place.name);

    // Does this piece of road leave the screen? Then a police car could start there.
    const length = place.far - place.next.far;
    let leaves = false;
    for (let d = 0; d <= length && !leaves; d += 3) {
      const x = place.next.x + ((place.x - place.next.x) * d) / (length || 1);
      const y = place.next.y + ((place.y - place.next.y) * d) / (length || 1);
      if (distanceOffScreen(x, y) > 12) {
        leaves = true;
        const isFree = !allVehicles().some((v) => Math.hypot(v.x - x, v.y - y) < 12);
        if (isFree) starts.push({ x, y, next: place.next });
      }
    }
    if (leaves || place.far > 400) continue;

    for (const { road, i } of junctions.get(place.name)) {
      if (i > 0) look(road, i - 1, place);
      if (i < road.p.length / 2 - 1 && !road.one) look(road, i + 1, place); // Never the wrong way!
    }
  }
  if (starts.length === 0) return null;

  // Pick one, then mark points along the whole way there.
  const trail = [];
  let place = starts[Math.floor(Math.random() * starts.length)];
  while (place.next) {
    const length = Math.hypot(place.next.x - place.x, place.next.y - place.y);
    for (let d = 0; d < length; d += 3) {
      trail.push({ x: place.x + ((place.next.x - place.x) * d) / length, y: place.y + ((place.next.y - place.y) * d) / length });
    }
    place = place.next;
  }
  trail.push({ x: target.x, y: target.y });
  return trail;
}

function sendBackup() {
  const trail = findWayTo(player, player.onFoot ? 80 : 20);
  if (trail === null || trail.length < 4) return false;
  const angle = Math.atan2(trail[3].y - trail[0].y, trail[3].x - trail[0].x);
  const police = newResponder(RESPONDER_TYPES[0], trail[0].x, trail[0].y, angle);
  police.speed = 20;
  joinChase(police, trail);
  responders.push(police);
  return true;
}

// ---------- Every moment ----------

// emergency.js calls this about 60 times a second.
function updateChase(time) {
  calmTime = Math.max(0, calmTime - time);
  nextStarIn = Math.max(0, nextStarIn - time);
  sinceLastRam += time;
  if (!isChasing() && sinceLastRam > RAM_MEMORY) carsRammed = 0;
  if (isChasing() && bustedTime <= 0) {
    chaseTime -= time;
    nextBackupIn -= time;
    if (backupsToSend > 0 && nextBackupIn <= 0 && splashTime <= 0) {
      if (sendBackup()) backupsToSend = backupsToSend - 1;
      nextBackupIn = 1; // the next one, or another try
    }
    updateOfficers(time);
    checkBusted(time);
    if (chaseTime <= 0) {
      stopChase();
      calmTime = 5;
      for (const responder of responders) {
        if (responder.scene) continue; // It still has someone to help.
        responder.leaving = true; // Time to go home.
        responder.age = LONGEST_TRIP;
      }
    }
  } else {
    updateOfficers(time); // They may still be walking back to their cars.
  }
  showChase();
}

// Have the police caught the player?
function checkBusted(time) {
  // Staying still near the police gets you busted, in a vehicle or on foot.
  const isClose = officers.some(function (officer) {
    return canCatchPlayer(officer) && Math.hypot(player.x - officer.x, player.y - officer.y) < BUSTED_DISTANCE;
  }) || responders.some(function (police) {
    return isChaser(police) && !police.empty && police.stunned <= 0 && Math.hypot(player.x - police.x, player.y - police.y) < BUSTED_DISTANCE;
  });
  const canCatch = isClose && splashTime <= 0 && Math.abs(player.speed) < BUSTED_SPEED;
  caughtTime = canCatch ? caughtTime + time : 0;

  // On foot, an officer can also run up and grab you.
  const canGrab = player.onFoot && headStart <= 0 && officerIsWithin(GRAB_DISTANCE);
  grabTime = canGrab ? grabTime + time : 0;

  if (caughtTime > BUSTED_AFTER || grabTime > GRAB_TIME) getBusted();
}

function getBusted() {
  bustedTime = BUSTED_SCREEN_TIME; // game.js takes the player to the police station after this
  player.speed = 0;
}

// ---------- The stars and countdown on the screen ----------

function showChase() {
  // The box appears during a chase, and as a warning once you've rammed a car.
  chaseBox.hidden = bustedTime > 0 || (!isChasing() && carsRammed === 0);
  if (chaseBox.hidden) return;
  let text = "★".repeat(wantedLevel) + "☆".repeat(MAX_WANTED - wantedLevel);
  if (isChasing()) text += " Police chase! " + Math.ceil(chaseTime);
  if (carsRammed > 0) text += " · Cars hit: " + carsRammed + " of " + CARS_PER_STAR;
  chaseBox.textContent = text;
}
