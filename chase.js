// This file runs the police chases and the wanted level.
// Bump into a police car, or ram too many other cars, and the police come after you!

// ---------- Settings: change these numbers and see what happens! ----------

const CHASE_TIME = 90;        // how many seconds the police chase you
const CHASE_SPEED = 46;       // metres per second (your own top speed is TOP_SPEED in game.js, which is a bit faster)
const CHASE_ACCELERATION = 9; // how quickly police cars speed up in a chase (yours is ACCELERATION in game.js)
const CHASE_CORNERS = 6;      // how fast they take corners (bigger is faster, and harder to lose)
const CHASE_OFF_ROAD = 11;    // how fast the police car goes on grass
const CHASE_GAP = 8;          // how close it gets, in metres (from the middle of each car)
const CARS_AT_EACH_STAR = [1, 3, 5, 6, 8]; // police cars after you at 1 star, 2 stars, 3 stars...
const MAX_WANTED = CARS_AT_EACH_STAR.length; // the most stars you can get (one for each number above)
const STAR_SPEED = 5;         // how fast you must hit a police car to earn another star (5 is 18 km/h)
const CARS_FOR_FIRST_STAR = 5; // how many cars you can ram before the police come after you
const CARS_PER_STAR = 3;      // how many more you can ram before you earn each star after that
const RAM_SPEED = 3;          // bumps slower than this don't count (3 is about 11 km/h)
const RAM_MEMORY = 60;        // seconds of careful driving before your rammed cars are forgotten
const BACKUP_DELAY = 2;       // seconds before another police car sets out
const SHORTCUT_CHANCE = 0.5;  // how often a police car tries another way to you (0 is never, 1 is always)
const SHORTCUT_TIME = 8;      // the most seconds a shortcut can take
const CARELESS_CHANCE = 0.4;  // how often the driver stops watching for traffic (0 is never, 1 is always)
const CARELESS_TIME = 2.5;    // how many seconds that lasts
const CHASE_WOBBLE = 0.15;    // how much police cars weave from side to side (0 is not at all)
const CRASH_TIME = 2;         // seconds a police car is stopped after it crashes
const NUDGE_AFTER = 1.5;      // seconds a police car waits behind another one before pushing it aside
const SQUEEZE_TIME = 4;       // after a chase, seconds that police cars in a jam may squeeze past each other
const NUDGE_SPEED = 4;        // how hard it pushes, in metres per second
const BUSTED_DISTANCE = 10;   // the police can catch you from this close, in metres
const BUSTED_SPEED = 3;       // if you're slower than this (3 is about 11 km/h), they can catch you
const BUSTED_AFTER = 2.5;     // how many seconds you can be that slow before you're busted
const BUSTED_SCREEN_TIME = 4; // how long the "BUSTED!" screen stays up

const chaseBox = document.getElementById("chase");
const chaseStars = document.getElementById("chase-stars");
const chaseText = document.getElementById("chase-text");

let wantedLevel = 0;    // how many stars you have
let chaseTime = 0;      // seconds left in the chase
let backupsToSend = 0;  // police cars that haven't arrived yet
let damagedPolice = []; // the damage on police cars that lost you, for when they catch up again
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

// The same, but without the SWAT trucks. They're extra, so they don't count as cars for your stars.
function isPoliceChaser(responder) {
  return isChaser(responder) && !isSwat(responder);
}

// ---------- Bumping into a first responder ----------

// game.js calls this when the player drives into one.
function bumpResponder(responder) {
  honk(responder);
  if (isChasing() && isPoliceCar(responder)) spotPlayer(); // hiding.js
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

// How many cars do you have to ram for the next star?
function carsForNextStar() {
  return wantedLevel === 0 ? CARS_FOR_FIRST_STAR : CARS_PER_STAR;
}

// game.js calls this when the player drives into a car or truck.
function ramVehicle(vehicle) {
  // Pushing against the same car only counts once, until you've left it alone for 3 seconds.
  const isNewHit = vehicle.ramWait <= 0;
  vehicle.ramWait = 3;
  if (!isNewHit || Math.abs(player.speed) < RAM_SPEED) return;

  carsRammed = carsRammed + 1;
  sinceLastRam = 0;
  if (isChasing()) {
    chaseTime = CHASE_TIME; // The countdown only runs out if you stop ramming cars.
    spotPlayer(); // Someone tells the police where you are.
  }
  if (carsRammed >= carsForNextStar()) {
    carsRammed = 0;
    if (wantedLevel < MAX_WANTED) addStar();
  }
}

function startChase(police) {
  if (isChasing() || calmTime > 0) return;
  wantedLevel = 0;
  backupsToSend = -1; // The police car you bumped is already here, so call one less.
  addStar();
  joinChase(police, [{ x: player.x, y: player.y }]);
  police.stunned = 1; // a short head start for the player
}

// How many police cars should be after you with this many stars?
function carsForStars(stars) {
  return stars === 0 ? 0 : CARS_AT_EACH_STAR[stars - 1]; // Lists count from 0, so 1 star is number 0.
}

// Each new star calls more police cars, and starts the countdown again.
function addStar() {
  const extraCars = carsForStars(wantedLevel + 1) - carsForStars(wantedLevel);
  wantedLevel = wantedLevel + 1;
  if (backupsToSend <= 0) nextBackupIn = BACKUP_DELAY; // If one is already on its way, don't delay it.
  backupsToSend = backupsToSend + extraCars;
  nextStarIn = 3;
  chaseTime = CHASE_TIME;
  spotPlayer(); // hiding.js
}

// Taking a police car, or squishing someone, means the most stars there are right away!
function wantedToMax() {
  wantedLevel = MAX_WANTED;
  chaseTime = CHASE_TIME;
  calmTime = 0;
  nextStarIn = 3;
  spotPlayer(); // hiding.js
  if (backupsToSend <= 0) nextBackupIn = BACKUP_DELAY; // If one is already on its way, don't delay it.
  backupsToSend = carsForStars(MAX_WANTED) - responders.filter(isPoliceChaser).length;
}

// "trail" is a list of places to follow, ending at the player.
function joinChase(police, trail) {
  police.trail = trail;
  police.silent = false; // The siren always comes on for a chase.
  police.leaving = false;
  police.fade = 1;
  police.stuck = 0;
  police.backingUp = 0;
  police.makeRoom = -1; // -1 is backward and 1 is forward
  police.shortcutTime = 0; // seconds left to finish a shortcut
  police.carelessTime = 0; // seconds until it watches for traffic again
  police.wobble = 0;
  police.wobbleGoal = 0;
  police.nextIdea = 1 + Math.random() * 3; // seconds until it changes its mind (see changeItsMind)
}

// Forget about the chase, such as when the player starts again somewhere else.
function stopChase() {
  wantedLevel = 0;
  chaseTime = 0;
  backupsToSend = 0;
  damagedPolice = [];
  roadblock = null;
  nextRoadblockIn = ROADBLOCK_EVERY / 2;
  calmTime = 0;
  carsRammed = 0;
  caughtTime = 0;
  grabTime = 0;
  bustedTime = 0;
  endSwat(); // swat.js
  stopHiding(); // hiding.js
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
  if (isHidden()) return; // Nobody knows where you are.
  if (player.isBoat || isSwimming()) return; // Nobody can follow you out to sea.
  if (splashTime <= 0 && Math.hypot(player.x - last.x, player.y - last.y) > 3) {
    trail.push({ x: player.x, y: player.y });
  }
}

// Follow the player's trail. Wherever the player could drive, the police can too.
// Officers on foot (see officers.js) use this too.
function chooseChaseTarget(responder, buildings, time) {
  if (isHidden()) return chooseSearchTarget(responder, buildings, time); // hiding.js
  if (responder.isSearching) stopSearching(responder);
  const playerDistance = Math.hypot(player.x - responder.x, player.y - responder.y);
  if (responder.shortcutTime > 0) {
    // On a shortcut, ignore the player's trail until we get to the end, or the player stops.
    const end = responder.trail[responder.trail.length - 1];
    const arrived = Math.hypot(end.x - responder.x, end.y - responder.y) < 12;
    if (!arrived && !player.onFoot && Math.abs(player.speed) > BUSTED_SPEED) {
      trimTrail(responder, buildings);
      const justStarted = responder.shortcutTime > SHORTCUT_TIME - 3; // Give it time to turn off.
      if (justStarted || playerDistance > 25 || !isClearTo(responder, player, buildings)) return aimAlongTrail(responder);
    }
    endShortcut(responder);
  }
  const trail = responder.trail;
  addToTrail(trail);
  trimTrail(responder, buildings);

  // Close to the player? Then drive right at them.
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

// ---------- Making each police car different ----------

// Every few seconds, a police car picks something new to do. It might weave to one side,
// stop watching for traffic, or try a shortcut. This is why they don't all copy you.
function changeItsMind(responder, time) {
  responder.wobble = moveToward(responder.wobble, responder.wobbleGoal, 0.3 * time);
  responder.carelessTime = Math.max(0, responder.carelessTime - time);
  if (responder.shortcutTime > 0) {
    responder.shortcutTime -= time;
    if (responder.shortcutTime <= 0) endShortcut(responder); // It's taking too long.
  }

  responder.nextIdea -= time;
  if (responder.nextIdea > 0) return;
  responder.nextIdea = 2 + Math.random() * 3;
  responder.wobbleGoal = (Math.random() * 2 - 1) * CHASE_WOBBLE;
  if (Math.random() < CARELESS_CHANCE) responder.carelessTime = CARELESS_TIME;
  if (Math.random() < SHORTCUT_CHANCE) tryShortcut(responder);
}

// Look for a different way to where the player is going, to cut them off.
function tryShortcut(responder) {
  const distance = Math.hypot(player.x - responder.x, player.y - responder.y);
  const isClosest = placeInLine(responder) === 0; // The closest one stays behind you.
  if (isHidden() || responder.shortcutTime > 0 || player.onFoot || player.isBoat || splashTime > 0 || player.speed < 8) return;
  if (distance < 20 || distance > 250 || (isClosest && distance < 60)) return;

  // Guess where the player will be in a few seconds.
  const ahead = Math.min(160, player.speed * 6);
  const goal = { x: player.x + Math.cos(player.angle) * ahead, y: player.y + Math.sin(player.angle) * ahead };
  const route = findRoute(responder, goal, true);
  if (route === null) return;

  // Is it really a different way? Some of it must be well off to the side of the player.
  const isDifferent = route.some(function (place) {
    const gapX = place.x - player.x;
    const gapY = place.y - player.y;
    return Math.abs(gapY * Math.cos(player.angle) - gapX * Math.sin(player.angle)) > 30;
  });
  if (!isDifferent) return;
  responder.trail = route;
  responder.shortcutTime = SHORTCUT_TIME;
}

// Go back to chasing the player the normal way.
function endShortcut(responder) {
  responder.shortcutTime = 0;
  responder.trail = findRoute(responder, player, false) || [{ x: player.x, y: player.y }];
}

// Find a way along the roads from a police car to a place. For a shortcut, we pretend some roads
// are longer than they are, so each police car picks a different way.
// The answer is a list of points to follow, or null if there's no good way.
function findRoute(responder, target, isShortcut) {
  const from = findNearestRoad(responder, 25);
  const to = findNearestRoad(target, 80);
  if (!from || !to) return null;
  const end = { x: to.x, y: to.y, far: 0, next: null };
  if (from.road === to.road && from.i === to.i) return isShortcut ? null : markPoints({ x: from.x, y: from.y, next: end });

  const playerRoad = isShortcut ? findNearestRoad(player, 20) : null;
  const pretend = new Map(); // how many times longer each road seems
  function howLong(road) {
    if (!isShortcut) return 1;
    if (!pretend.has(road)) {
      const isPlayers = playerRoad && (road === playerRoad.road || (road.name && road.name === playerRoad.road.name));
      pretend.set(road, (isPlayers ? 6 : 1) + Math.random() * 1.5);
    }
    return pretend.get(road);
  }

  // Search outward from the target until we reach the police car's piece of road.
  const toVisit = [];
  function look(road, i, next) {
    const x = road.p[i * 2];
    const y = road.p[i * 2 + 1];
    toVisit.push({ x, y, name: pointName(road, i), far: next.far + Math.hypot(x - next.x, y - next.y) * howLong(road), next });
  }
  look(to.road, to.i, end);
  if (!to.road.one) look(to.road, to.i + 1, end);

  const ends = [pointName(from.road, from.i), pointName(from.road, from.i + 1)];
  const done = new Set();
  while (toVisit.length > 0) {
    let closest = 0;
    for (let i = 1; i < toVisit.length; i++) {
      if (toVisit[i].far < toVisit[closest].far) closest = i;
    }
    const place = toVisit.splice(closest, 1)[0];
    if (place.far > 1200) return null;
    if (done.has(place.name)) continue;
    done.add(place.name);

    if (ends.includes(place.name)) {
      // Shortcuts have to start ahead of the police car, so it doesn't stop to turn around.
      const inFront = (place.x - from.x) * Math.cos(responder.angle) + (place.y - from.y) * Math.sin(responder.angle);
      if (!isShortcut || inFront > -3) return markPoints({ x: from.x, y: from.y, next: place });
      continue;
    }
    for (const { road, i } of junctions.get(place.name)) {
      if (i > 0) look(road, i - 1, place);
      if (i < road.p.length / 2 - 1 && !road.one) look(road, i + 1, place);
    }
  }
  return null;
}

// A police car has driven into a car or truck! They both stop for a moment.
function crashIntoTraffic(responder, vehicle) {
  const speed = Math.abs(responder.speed);
  const distance = Math.hypot(responder.x - player.x, responder.y - player.y);
  playCrash(speed * Math.max(0, 1 - distance / 150)); // quieter when it's far away
  honk(vehicle);
  vehicle.stunned = CRASH_TIME;
  responder.stunned = CRASH_TIME;
  responder.carelessTime = 0;
  damageOther(responder, speed, vehicle); // damage.js
  damageOther(vehicle, speed, responder);
}

// Is this one finished with the chase, and on its way home?
function isGoingHome(responder) {
  return !isChaser(responder) && !responder.scene && !responder.empty && !isBlocking(responder);
}

// When lots of police cars leave at once, they'd block each other forever. So two that are both
// going home can squeeze past each other after a wait. They never do this to a roadblock or a chase.
function canSqueezePast(responder, other) {
  return responder.squeezeTime > 0 && isGoingHome(responder) && isGoingHome(other);
}

// A first responder has driven into another one. "responder" is the one that was moving.
// Hitting a stopped car at speed, like a roadblock, is a real crash. Otherwise it waits, then nudges past.
function hitResponder(responder, other, time) {
  const speed = Math.abs(responder.speed);
  const goX = Math.cos(responder.angle) * Math.sign(responder.speed);
  const goY = Math.sin(responder.angle) * Math.sign(responder.speed);
  if (speed > 6 && Math.abs(other.speed) < 1) {
    playCrash(speed * loudnessAt(responder));
    shove(responder, other, goX, goY, speed * 0.6, []); // ramming.js
    responder.stunned = CRASH_TIME;
    responder.carelessTime = 0;
    damageOther(responder, speed, other);
    damageOther(other, speed, responder);
    return;
  }
  responder.policeWait += time;
  if (responder.policeWait < NUDGE_AFTER) return;
  if (isGoingHome(responder) && isGoingHome(other)) {
    responder.squeezeTime = SQUEEZE_TIME;
    responder.policeWait = 0;
    return;
  }
  const stunned = other.stunned;
  shove(responder, other, goX, goY, NUDGE_SPEED, []);
  other.stunned = stunned; // A nudge doesn't hurt.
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
    return isChaser(other) && !isBlocking(other) && Math.hypot(other.x - player.x, other.y - player.y) < distance;
  }).length;
}

// Everyone on foot who's close in front of the police car.
function peopleAhead(responder) {
  const reach = Math.max(8, responder.speed * 0.8) + 3;
  const cos = Math.cos(responder.angle);
  const sin = Math.sin(responder.angle);
  return everyoneOnFoot().filter(function (person) {
    const gapX = person.x - responder.x;
    const gapY = person.y - responder.y;
    const ahead = gapX * cos + gapY * sin;
    const side = Math.abs(-gapX * sin + gapY * cos);
    return ahead > 0 && ahead < reach && side < ahead + 3 && !vehiclesTouch(person, responder);
  });
}

function driveChase(responder, time) {
  if (isGameOver()) {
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
  if (isBlocking(responder)) {
    responder.speed = 0; // It's parked across the road (see roadblocks.js).
    return;
  }

  // Only check the things close to the police car.
  const buildings = near.buildings.filter(function (b) {
    return b.right > responder.x - 45 && b.left < responder.x + 45 && b.bottom > responder.y - 45 && b.top < responder.y + 45;
  });
  // If traffic has boxed it in for a while, let it squeeze past. It never goes through other police cars or concrete.
  const vehicles = (responder.stuck > 3 ? responders : allVehicles().concat(patients)).concat(concrete).filter(function (vehicle) {
    if (responders.includes(vehicle) && canSqueezePast(responder, vehicle)) return false;
    return vehicle !== responder && Math.hypot(vehicle.x - responder.x, vehicle.y - responder.y) < 45 && !vehiclesTouch(vehicle, responder);
  });
  // The nearby lists are made around the player. Far away from there, just trust the trail.
  const canCheck = Math.hypot(responder.x - player.x, responder.y - player.y) < 180;

  if (isChaser(responder)) changeItsMind(responder, time);
  const isCareless = isChaser(responder) && responder.carelessTime > 0;
  // Even a careless driver steers around people.
  const watchFor = (isCareless ? vehicles.filter((vehicle) => !traffic.includes(vehicle) && !isBlocking(vehicle)) : vehicles).concat(peopleAhead(responder));

  let target;
  if (responder.scene) {
    trimTrail(responder, buildings); // An ambulance or fire truck on its way to help (see rescue.js).
    target = aimAlongTrail(responder);
  } else {
    target = isChaser(responder) ? chooseChaseTarget(responder, buildings, time) : returnToRoad(responder);
  }
  if (target === null) return;
  const gapX = target.x - responder.x;
  const gapY = target.y - responder.y;
  const distance = Math.hypot(gapX, gapY);
  let wanted = Math.atan2(gapY, gapX);
  if (isChaser(responder) && canCheck && distance > 12) wanted += responder.wobble;

  // Try the direction we want, then others on each side, and pick the best one.
  let direction = wanted;
  const reach = Math.min(distance, Math.max(8, responder.speed * 0.8));
  let space = reach;
  if (canCheck) {
    let bestScore = -Infinity;
    for (const turn of [0, 0.15, -0.15, 0.35, -0.35, 0.7, -0.7, 1.2, -1.2]) {
      const clear = clearDistance(responder, wanted + turn, reach, buildings, watchFor);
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
  let speed = isChaser(responder) ? CHASE_SPEED * damagedSpeed(responder) : 15;
  if (responder.scene) {
    // Hurry, but stop before reaching the patient.
    const left = Math.hypot(responder.scene.x - responder.x, responder.scene.y - responder.y) - responder.scene.gap;
    speed = Math.min(RESPONDER_SPEED, Math.sqrt(2 * 9 * Math.max(0, left)));
  } else if (isHidden() && responder.isLooking) {
    speed = Math.min(speed, SEARCH_SPEED);
  }
  speed = Math.min(speed, Math.max(6, (isChaser(responder) ? CHASE_CORNERS : 9) / Math.max(0.01, Math.abs(turn))));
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
  if (isInWire(responder)) speed = Math.min(speed, WIRE_SPEED); // barriers.js
  if (responder.stunned > 0 || wantsOut(responder)) speed = 0;

  // If it's stuck, back up for a moment and try again.
  if (responder.backingUp > 0 && !wantsOut(responder)) {
    responder.backingUp -= time;
    speed = -5;
  }
  const faster = isChaser(responder) ? CHASE_ACCELERATION : 14;
  responder.speed = moveToward(responder.speed, speed, (speed < responder.speed ? 26 : faster) * time);

  const before = { x: responder.x, y: responder.y, angle: responder.angle };
  const grip = Math.max(-1, Math.min(1, responder.speed / 8));
  const mostTurn = 3 * Math.abs(grip) * time;
  responder.angle += Math.max(-mostTurn, Math.min(mostTurn, turn));
  responder.x += Math.cos(responder.angle) * responder.speed * time;
  responder.y += Math.sin(responder.angle) * responder.speed * time;

  // Never drive into the player, a building, the water or another vehicle.
  const hitsPlayer = splashTime <= 0 && vehiclesTouch(responder, player);
  const hitVehicle = canCheck && vehicles.find((vehicle) => vehiclesTouch(vehicle, responder));
  const hitsOther = canCheck && (hitVehicle || hasCrashed(responder) || isDeepWater(responder.x, responder.y));
  if (hitsPlayer || hitsOther) {
    if (isChaser(responder) && traffic.includes(hitVehicle) && responder.speed > 6) crashIntoTraffic(responder, hitVehicle);
    if (!hitsPlayer && responders.includes(hitVehicle) && responder.speed !== 0) hitResponder(responder, hitVehicle, time);
    if (concrete.includes(hitVehicle) && responder.speed > 6) {
      playCrash(responder.speed * loudnessAt(responder));
      damageOther(responder, responder.speed, hitVehicle);
      responder.stunned = CRASH_TIME;
    }
    Object.assign(responder, before);
    if (target === player && distance < 6) responder.makeRoom = -responder.makeRoom;
    responder.speed = hitsPlayer && !hitsOther ? Math.min(responder.speed, Math.abs(player.speed)) : 0;
  } else {
    responder.policeWait = Math.max(0, responder.policeWait - time * 0.3);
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

// Which piece of road is closest to a place? The answer is null if it's farther than "reach".
// It skips driveways and parking lot lanes, unless "useLanes" is true.
function findNearestRoad(place, reach, useLanes = false) {
  let nearest = null;
  for (const road of near.roads) {
    if (!road.kmh && !useLanes) continue;
    for (let i = 0; i < road.p.length / 2 - 1; i++) {
      const step = makeStep(road, i, i + 1);
      const length = Math.hypot(step.endX - step.x, step.endY - step.y);
      const along = Math.max(0, Math.min(length, (place.x - step.x) * step.dx + (place.y - step.y) * step.dy));
      const x = step.x + step.dx * along;
      const y = step.y + step.dy * along;
      const distance = Math.hypot(place.x - x, place.y - y);
      if (distance < reach && (!nearest || distance < nearest.distance)) nearest = { road, i, x, y, distance };
    }
  }
  return nearest;
}

// Each place knows which place comes next. Mark points along the whole way.
function markPoints(place) {
  const trail = [];
  while (place.next) {
    const length = Math.hypot(place.next.x - place.x, place.next.y - place.y);
    for (let d = 0; d < length; d += 3) {
      trail.push({ x: place.x + ((place.next.x - place.x) * d) / length, y: place.y + ((place.next.y - place.y) * d) / length });
    }
    place = place.next;
  }
  trail.push({ x: place.x, y: place.y });
  return trail;
}

// Find a way to reach a place, starting just off the screen. "reach" is how far it can be from a road.
// We search outward from the place, one road at a time, always going to the closest place next.
// The answer is a list of points to follow, or null if there's no way there.
function findWayTo(target, reach) {
  const start = findNearestRoad(target, reach);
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

  // If the target is moving fast, a police car that starts behind it would never catch up.
  // So start ahead of it if we can.
  const ahead = starts.filter(function (place) {
    return (place.x - target.x) * Math.cos(target.angle) + (place.y - target.y) * Math.sin(target.angle) > 0;
  });
  const choices = target.speed > 10 && ahead.length > 0 ? ahead : starts;

  // Pick one, then mark points along the whole way there.
  const trail = markPoints(choices[Math.floor(Math.random() * choices.length)]);
  trail.push({ x: target.x, y: target.y });
  return trail;
}

// "type" is what to send: a police car, or a SWAT truck (see swat.js).
function sendBackup(type) {
  const place = knownPlace(); // hiding.js
  const trail = findWayTo(place, place.onFoot || place.isBoat ? 80 : 20);
  if (trail === null || trail.length < 4) return false;
  const angle = Math.atan2(trail[3].y - trail[0].y, trail[3].x - trail[0].x);
  const police = newResponder(type, trail[0].x, trail[0].y, angle);
  police.speed = 20;
  joinChase(police, trail);
  Object.assign(police, (type.isSwat ? swatDamage : damagedPolice).shift()); // This does nothing if the list is empty.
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
  if (isChasing() && !isGameOver()) {
    chaseTime -= time;
    if (chaseTime <= 0) {
      escapeChase(); // The countdown ran out, so they give up.
      return showChase();
    }
    nextBackupIn -= time;
    if (backupsToSend > 0 && nextBackupIn <= 0 && splashTime <= 0) {
      if (sendBackup(RESPONDER_TYPES[0])) backupsToSend = backupsToSend - 1;
      nextBackupIn = 0.6; // the next one, or another try
    }
    updateHiding(time); // hiding.js
    if (!isChasing()) return showChase(); // You got away!
    updateSwat(time);
    updateRoadblock(time);
    updateOfficers(time);
    checkBusted(time);
  } else {
    updateOfficers(time); // They may still be walking back to their cars.
  }
  showChase();
}

// You got away! This happens when the countdown ends, or when you take a boat (see boats.js).
function escapeChase() {
  stopChase();
  calmTime = 5;
  for (const responder of responders) {
    if (responder.scene) continue; // It still has someone to help.
    if (isChaser(responder)) responder.silent = true; // The siren stops, but the lights keep flashing.
    responder.leaving = true; // Time to go home.
    responder.age = LONGEST_TRIP;
  }
}

// Have the police caught the player?
function checkBusted(time) {
  // Staying still near the police gets you busted, in a vehicle or on foot.
  const isClose = !isHidden() && officers.some(function (officer) {
    return canCatchPlayer(officer) && Math.hypot(player.x - officer.x, player.y - officer.y) < BUSTED_DISTANCE;
  }) || responders.some(function (police) {
    return !isHidden() && isChaser(police) && !police.empty && police.stunned <= 0 && Math.hypot(player.x - police.x, player.y - police.y) < BUSTED_DISTANCE;
  });
  // They won't get wet, so a swimmer is only caught by an officer close enough to grab them.
  const canCatch = isClose && splashTime <= 0 && !isSwimming() && Math.abs(player.speed) < BUSTED_SPEED;
  caughtTime = canCatch ? caughtTime + time : 0;

  // On foot, an officer can also run up and grab you.
  const canGrab = player.onFoot && !isHidden() && headStart <= 0 && officerIsWithin(GRAB_DISTANCE);
  grabTime = canGrab ? grabTime + time : 0;

  if (caughtTime > BUSTED_AFTER || grabTime > GRAB_TIME) getBusted();
}

function getBusted() {
  bustedTime = BUSTED_SCREEN_TIME; // game.js takes the player to the closest police station after this
  player.speed = 0;
}

// ---------- The stars and countdown on the screen ----------

function showChase() {
  showHiding(); // hiding.js
  // The box appears during a chase, and as a warning once you've rammed a car.
  chaseBox.hidden = isGameOver() || (!isChasing() && carsRammed === 0);
  if (chaseBox.hidden) return;
  chaseStars.textContent = "★".repeat(wantedLevel) + "☆".repeat(MAX_WANTED - wantedLevel);
  chaseBox.classList.toggle("searching", isHidden()); // The stars flash while they search for you.
  let text = "";
  if (isHidden()) text += " Searching for you";
  else if (isChasing()) text += " Police chase! " + Math.ceil(chaseTime);
  if (carsRammed > 0) text += " · Cars hit: " + carsRammed + " of " + carsForNextStar();
  chaseText.textContent = text;
}
