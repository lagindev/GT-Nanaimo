// This file runs the pedestrians, and the drivers left behind when you take their vehicle.
// They stay off the road, jump out of the way when you drive at them, and run from
// police chases, explosions, burning vehicles and your horn.

// ---------- Settings: change these numbers and see what happens! ----------

const PEDESTRIAN_COUNT = 40;  // the most people at one time, by day (0 turns pedestrians off)
const SEE_DISTANCE = 16;      // how far away they notice you driving at them, in metres
const SLOWEST_REACTION = 0.9; // some people take this many seconds to react, and others are quicker
const JUMP_SPEED = 5.5;       // how fast they jump aside, in metres per second
const SQUISH_SPEED = 6;       // hitting someone slower than this just pushes them (6 is about 22 km/h)
const SHOCK_TIME = 2.5;       // seconds officers and rescue crews stand still after losing their vehicle
const STROLL_SPEED = 1.4;     // how fast they wander, in metres per second
const HURRY_SPEED = 3;        // how fast they get off the road
const FEAR_DISTANCE = 45;     // during a chase, they run from police cars closer than this, in metres
const BLAST_FEAR = 60;        // they run from explosions closer than this, in metres (twice as far for tankers)
const FIRE_FEAR = 30;         // the same, for vehicles that are on fire
const HORN_FEAR = 20;         // the same, for your horn when you press H
const SPRINT_SPEED = 6;       // how fast they run away (you run at 6.5)
const PANIC_TIME = 3;         // seconds they keep running after the danger has gone
const CARJACK_RUN = 20;       // how many metres a driver sprints after losing their vehicle
const ROAD_EDGE = 1.2;        // how far they stay from the road, in metres
const CLOTHES_COLORS = ["#4f8f6b", "#8a4fa3", "#d97b3a", "#e8e4da", "#3f6fb0", "#c25b78"];
const HAIR_COLORS = ["#2a1c14", "#5a3a22", "#a8763e", "#c9c4bb", "#111111"];

const STROLL_TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2];

let people = [];
let fillStreets = true;       // At the start, people may appear on the screen too.

function pickOne(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// walking.js calls this when the player takes a vehicle that had a driver. They run for it!
function leaveDriverBehind(vehicle) {
  if (vehicle.rider) letRiderOut(vehicle, true); // taxis.js
  const door = findDoor(vehicle);
  if (door === null) return;
  const away = Math.atan2(door.y - vehicle.y, door.x - vehicle.x);
  const driver = makePedestrian(door.x, door.y, away);
  scareOff(driver, away);
  people.push(driver);
}

// Make someone sprint away in this direction.
function scareOff(person, away) {
  person.fleeAngle = away;
  person.runLeft = CARJACK_RUN;
  person.scared = CARJACK_RUN / SPRINT_SPEED + 3; // a few extra seconds, in case something is in the way
}

function makePedestrian(x, y, angle) {
  const person = makePerson(x, y, angle);
  person.shirt = pickOne(CLOTHES_COLORS);
  person.hair = pickOne(HAIR_COLORS);
  person.reaction = 0.1 + Math.random() * (SLOWEST_REACTION - 0.1);
  person.noticed = 0; // how long they've been watching you come at them
  person.jumping = 0; // counts down while they jump aside
  person.scared = 0;  // counts down while they run from danger
  person.sidewalkSpot = 0.3 + Math.random() * 0.6; // which part of the sidewalk they like (see sidewalks.js)
  person.seenDanger = 0; // how long they've been watching a police car, fire or explosion
  return person;
}

// Add someone beside a random street nearby.
function tryToAddPedestrian() {
  const road = near.roads[Math.floor(Math.random() * near.roads.length)];
  if (!road || !road.kmh || road.kmh >= 80) return; // nobody walks beside the highway
  const from = Math.floor(Math.random() * (road.p.length / 2 - 1));
  const step = makeStep(road, from, from + 1);
  const along = Math.random() * Math.hypot(step.endX - step.x, step.endY - step.y);
  const across = (road.w / 2 + ROAD_EDGE + 0.2 + Math.random() * 1.5) * (Math.random() < 0.5 ? 1 : -1);
  const x = step.x + step.dx * along - step.dy * across;
  const y = step.y + step.dy * along + step.dx * across;

  const off = distanceOffScreen(x, y);
  if (off > 50 || (off < 5 && !fillStreets)) return;
  if (people.some((person) => Math.hypot(person.x - x, person.y - y) < 4)) return;
  if (isOnStreet(x, y) || !canStand(x, y, allVehicles())) return;
  const angle = Math.atan2(step.dy, step.dx) + (Math.random() < 0.5 ? Math.PI : 0);
  people.push(makePedestrian(x, y, angle));
}

// Which way does the closest street go? The answer is the direction most like the one we're facing.
function streetDirection(person) {
  let nearest = 25;
  let direction = person.angle;
  for (const road of near.roads) {
    if (!road.kmh || person.x < road.left - 25 || person.x > road.right + 25) continue;
    if (person.y < road.top - 25 || person.y > road.bottom + 25) continue;
    for (let i = 0; i < road.p.length / 2 - 1; i++) {
      const piece = { p: road.p.slice(i * 2, i * 2 + 4) };
      const distance = distanceToLine(piece, person.x, person.y);
      if (distance >= nearest) continue;
      nearest = distance;
      direction = Math.atan2(piece.p[3] - piece.p[1], piece.p[2] - piece.p[0]);
    }
  }
  return Math.cos(direction - person.angle) < 0 ? direction + Math.PI : direction;
}

// ---------- Jumping out of the way ----------

// Is the player or a first responder driving at this person? If so, they jump aside.
// The answer is true while they're in the air.
function jumpAside(person, time) {
  if (person.jumping > 0) {
    person.jumping -= time;
    const x = person.x + Math.cos(person.angle) * JUMP_SPEED * time;
    const y = person.y + Math.sin(person.angle) * JUMP_SPEED * time;
    if (canStand(x, y, [])) {
      person.x = x;
      person.y = y;
    }
    return true;
  }

  // You have no siren, so they take a moment to react to you.
  const inDanger = !player.onFoot && splashTime <= 0 && Math.abs(player.speed) > 3 && isInPath(person, player, SEE_DISTANCE);
  person.noticed = inDanger ? person.noticed + time : 0;
  if (person.noticed > person.reaction) return jumpFrom(person, player);

  // Everyone hears a siren coming, so they're ready to jump.
  const danger = responders.find(function (responder) {
    return Math.abs(responder.speed) > 2 && isInPath(person, responder, Math.max(6, Math.abs(responder.speed) * 0.7));
  });
  return danger !== undefined && jumpFrom(person, danger);
}

// Which way is a vehicle moving? It could be backing up.
function wayOf(vehicle) {
  return vehicle.speed < 0 ? vehicle.angle + Math.PI : vehicle.angle;
}

// How far is someone to the right of where a vehicle is heading? Less than 0 is to the left.
function sideOf(person, vehicle) {
  const way = wayOf(vehicle);
  return -(person.x - vehicle.x) * Math.sin(way) + (person.y - vehicle.y) * Math.cos(way);
}

// Will this vehicle hit them if it goes straight for this many metres?
function isInPath(person, vehicle, reach) {
  const way = wayOf(vehicle);
  const ahead = (person.x - vehicle.x) * Math.cos(way) + (person.y - vehicle.y) * Math.sin(way);
  return ahead > 0 && ahead < reach && Math.abs(sideOf(person, vehicle)) < vehicle.width / 2 + 1;
}

// Jump to the closer side. If there's a wall there, try the other one.
function jumpFrom(person, vehicle) {
  const way = wayOf(vehicle);
  const closer = sideOf(person, vehicle) >= 0 ? 1 : -1;
  for (const direction of [closer, -closer]) {
    const angle = way + (direction * Math.PI) / 2;
    if (!canStand(person.x + Math.cos(angle) * 2, person.y + Math.sin(angle) * 2, [])) continue;
    person.angle = angle;
    person.jumping = 0.45;
    person.noticed = 0;
    person.waiting = 1.5; // They need a moment afterward.
    person.wayOff = null;
    return true;
  }
  return false;
}

// ---------- Running from danger ----------

// Even a quick honk is remembered for a moment, so people who react slowly still run.
let hornTime = 0;

function rememberHorn(time) {
  hornTime = keys.KeyH && canUseHorn() ? SLOWEST_REACTION + 0.1 : Math.max(0, hornTime - time);
}

// List everything scary right now. "reach" is how close someone must be to run from it, in metres.
function findDangers() {
  const dangers = [];
  if (hornTime > 0) dangers.push({ x: player.x, y: player.y, reach: HORN_FEAR, isHorn: true });
  if (isChasing()) {
    for (const car of responders.filter(isChaser)) dangers.push({ x: car.x, y: car.y, reach: FEAR_DISTANCE });
  }
  for (const vehicle of vehiclesToAvoid()) {
    const isBurning = !vehicle.isWreck && (vehicle.fuse > 0 || vehicle.hits >= FIRE_HITS);
    if (isBurning) dangers.push({ x: vehicle.x, y: vehicle.y, reach: FIRE_FEAR * (blastSize(vehicle) > 1 ? 2 : 1) });
  }
  for (const explosion of explosions) {
    if (explosion.noRing) continue; // The small fireballs are part of a big one that's already on the list.
    dangers.push({ x: explosion.x, y: explosion.y, reach: BLAST_FEAR * (explosion.size > 1 ? 2 : 1) });
  }
  return dangers;
}

// Anyone close to danger gets scared and runs. Some people react sooner than others.
function watchForDanger(person, dangers, time) {
  person.scared = Math.max(0, (person.scared || 0) - time);
  const close = dangers.filter(function (danger) {
    if (danger.isHorn && person.isCustomer) return false; // They called you, so they don't mind (see taxis.js).
    return Math.hypot(danger.x - person.x, danger.y - person.y) < danger.reach;
  });
  person.seenDanger = close.length > 0 ? (person.seenDanger || 0) + time : 0;
  if (person.seenDanger > person.reaction) {
    person.fleeAngle = awayFrom(person, close);
    if (person.scared <= 0) {
      // Choose where to run right away.
      person.strollTime = 0;
      person.wayOff = null;
    }
    person.scared = PANIC_TIME;
  }
  if (person.scared > 0) person.waiting = 0; // No time to stand around!
}

// The direction that leads away from all of these dangers. The closest ones matter most.
function awayFrom(person, dangers) {
  let x = 0;
  let y = 0;
  for (const danger of dangers) {
    const gapX = person.x - danger.x;
    const gapY = person.y - danger.y;
    const distance = Math.max(1, Math.hypot(gapX, gapY));
    x += gapX / distance ** 2;
    y += gapY / distance ** 2;
  }
  return Math.atan2(y, x);
}

// Look in up to 16 directions, and pick the one that's clear and leads away best.
function findEscape(person) {
  let best = person.fleeAngle;
  let bestScore = 0;
  const vehicles = vehiclesToAvoid().filter(function (vehicle) {
    return Math.hypot(vehicle.x - person.x, vehicle.y - person.y) < 14 && !vehiclesTouch(vehicle, person);
  });
  for (let i = 0; i < 16; i++) {
    // Start with straight away, then look further and further to each side.
    const turn = (Math.ceil(i / 2) / 8) * Math.PI * (i % 2 === 0 ? 1 : -1);
    const angle = person.fleeAngle + turn;
    let clear = 0; // how many metres they can run this way
    for (let distance = 1.5; distance <= 7.5; distance += 1.5) {
      const x = person.x + Math.cos(angle) * distance;
      const y = person.y + Math.sin(angle) * distance;
      if (!canStand(x, y, vehicles) || isOnStreet(x, y)) break;
      clear = distance;
    }
    const score = clear * (1.2 + Math.cos(turn));
    if (score > bestScore) {
      best = angle;
      bestScore = score;
    }
    if (clear === 7.5) break; // All clear! The directions after this one are no better.
  }
  return best;
}

// ---------- Staying off the road ----------

// Driveways and parking lots are fine to walk on, but streets with traffic aren't.
function isOnStreet(x, y) {
  return near.roads.some(function (road) {
    if (!road.kmh) return false;
    const reach = road.w / 2 + ROAD_EDGE;
    if (x < road.left - reach || x > road.right + reach) return false;
    if (y < road.top - reach || y > road.bottom + reach) return false;
    return distanceToLine(road, x, y) < reach;
  });
}

// Look in bigger and bigger circles for a place that's off the road.
// The answer is null if there isn't one close by, such as on a long bridge.
function findWayOffStreet(person) {
  for (let distance = 2; distance <= 40; distance += 2) {
    for (let i = 0; i < 16; i++) {
      const angle = person.angle + (i / 16) * Math.PI * 2;
      // Nobody runs back past the thing they're running from.
      if ((person.runLeft > 0 || person.scared > 0) && Math.cos(angle - person.fleeAngle) < 0) continue;
      const place = { x: person.x + Math.cos(angle) * distance, y: person.y + Math.sin(angle) * distance };
      if (!isOnStreet(place.x, place.y) && canStand(place.x, place.y, []) && isClearTo(person, place, near.buildings)) return place;
    }
  }
  return null;
}

// Every vehicle a person has to walk around, including the one you're driving.
function vehiclesToAvoid() {
  return player.onFoot ? allVehicles() : allVehicles().concat(player);
}

// Stand for a while, or walk around. Officers who lost their car use this too.
function wander(person, time) {
  person.onStreet = isOnStreet(person.x, person.y); // Drivers stop for people on the street.
  person.waiting = Math.max(0, (person.waiting || 0) - time);
  if (person.waiting > 0) {
    person.speed = 0;
    return;
  }

  // Using a crosswalk? (see crosswalks.js)
  person.crossRest = Math.max(0, (person.crossRest || 0) - time);
  if (person.scared > 0) person.crossing = null; // Forget that, run!
  if (person.crossing) {
    useCrosswalk(person, time);
    return;
  }

  // On the street? Then get off it before doing anything else.
  if (person.onStreet) {
    if (!person.wayOff) person.wayOff = findWayOffStreet(person);
    const goal = person.wayOff;
    const direction = goal ? Math.atan2(goal.y - person.y, goal.x - person.x) : person.angle;
    // If a vehicle blocks the way for too long, squeeze past it.
    const vehicles = person.blockedTime > 2 ? [] : vehiclesToAvoid();
    const moved = walk(person, direction, person.scared > 0 ? SPRINT_SPEED : HURRY_SPEED, time, STROLL_TURNS, vehicles);
    const distance = goal ? Math.hypot(goal.x - person.x, goal.y - person.y) : 0;
    const closer = moved && (!goal || distance < person.goalDistance - 0.001);
    person.blockedTime = closer ? 0 : (person.blockedTime || 0) + time;
    person.goalDistance = distance;
    if (goal && distance < 0.3) person.wayOff = null;
    if (person.blockedTime > 4) {
      // Still no luck, so turn and look for another way.
      person.wayOff = null;
      person.blockedTime = 0;
      person.goalDistance = Infinity;
      person.angle += 1 + Math.random() * 4;
    }
    return;
  }
  person.wayOff = null;
  person.blockedTime = 0;
  person.goalDistance = Infinity;

  // Running from danger? Then check for a better way to go twice a second.
  if (person.scared > 0) {
    person.strollTime = (person.strollTime || 0) - time;
    if (person.strollTime <= 0) {
      person.strollTime = 0.4 + Math.random() * 0.2; // so they don't all check at the same moment
      person.heading = findEscape(person);
    }
    const moved = walk(person, person.heading, SPRINT_SPEED, time, STROLL_TURNS, vehiclesToAvoid(), isOnStreet);
    if (!moved) person.strollTime = Math.min(person.strollTime, 0.1); // Blocked, so look again soon.
    return;
  }

  // Pick a new direction every few seconds, and stop for a rest sometimes.
  person.strollTime = (person.strollTime || 0) - time;
  if (person.strollTime <= 0) {
    person.strollTime = 4 + Math.random() * 8;
    person.heading = streetDirection(person);
    if (Math.random() < 0.15) person.heading += Math.PI; // Turn back sometimes.
    if (Math.random() < 0.2) person.waiting = 1 + Math.random() * 2;
  }
  // Is there a sidewalk close by? Then follow it. They check twice a second.
  person.nextLook = (person.nextLook || 0) - time;
  if (person.nextLook <= 0) {
    person.nextLook = 0.4 + Math.random() * 0.2;
    person.crossing = chooseCrosswalk(person);
    const direction = followSidewalk(person); // sidewalks.js
    if (direction !== null) person.heading = direction;
  }
  // The last part means "never step onto the street".
  if (walk(person, person.heading, STROLL_SPEED, time, STROLL_TURNS, vehiclesToAvoid(), isOnStreet)) {
    person.heading = person.angle;
  } else {
    person.heading += Math.PI * (0.5 + Math.random()); // Nowhere to go, so turn around.
  }
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second.
function updatePeople(time) {
  const tries = fillStreets ? 400 : 3;
  const most = Math.round(PEDESTRIAN_COUNT * crowdSize()); // fewer at night (daynight.js)
  for (let i = 0; i < tries && people.length < most; i++) tryToAddPedestrian();
  fillStreets = false;

  rememberHorn(time);
  const dangers = findDangers();
  for (const person of people) {
    watchForDanger(person, dangers, time);
    const { x, y } = person;
    if (!jumpAside(person, time) && !meetTaxi(person, time)) wander(person, time);
    if (person.runLeft > 0) {
      // This driver just lost their vehicle. Have they run far enough?
      person.runLeft -= Math.hypot(person.x - x, person.y - y);
      if (person.runLeft <= 0 && person.seenDanger <= 0) person.scared = 0;
    }
  }
  dodgeResponders();
  countWalkers(); // crosswalks.js
  people = people.filter((person) => person.isCustomer || distanceOffScreen(person.x, person.y) < 60);
}

// First responders never drive through anyone. This is for people who couldn't get away in time.
function dodgeResponders() {
  for (const responder of responders) {
    if (Math.abs(responder.speed) < 0.5) continue;
    for (const person of everyoneOnFoot()) {
      if (vehiclesTouch(person, responder)) pushAside(person, responder);
    }
  }
}

// Move someone to the closer side of a vehicle, or the other side if there's a wall there.
function pushAside(person, vehicle) {
  const rightX = -Math.sin(vehicle.angle);
  const rightY = Math.cos(vehicle.angle);
  const side = (person.x - vehicle.x) * rightX + (person.y - vehicle.y) * rightY >= 0 ? 1 : -1;
  for (const direction of [side, -side]) {
    const x = vehicle.x + rightX * direction * (vehicle.width / 2 + 1.2);
    const y = vehicle.y + rightY * direction * (vehicle.width / 2 + 1.2);
    if (!canStand(x, y, [])) continue;
    person.x = x;
    person.y = y;
    break;
  }
  person.wayOff = null;
}

// Everyone on foot who isn't the player.
function everyoneOnFoot() {
  return people.concat(officers, crewOnFoot());
}

// game.js calls this while the player is driving. Slow bumps push people aside, but fast ones squish them.
function dodgePlayer() {
  if (Math.abs(player.speed) < 0.5) return;
  for (const person of everyoneOnFoot()) {
    if (!vehiclesTouch(person, player)) continue;
    // Officers and rescue crews are always quick enough to get away.
    if (people.includes(person) && Math.abs(player.speed) > SQUISH_SPEED) {
      squish(person);
      continue;
    }
    pushAside(person, player);
    person.stunned = 1; // officers.js uses this
    person.waiting = Math.max(person.waiting || 0, 1);
  }
}
