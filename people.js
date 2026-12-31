// This file runs the people left behind when you take their vehicle.
// They stand there in shock, get off the road, then wander around.

// ---------- Settings: change these numbers and see what happens! ----------

const SHOCK_TIME = 2.5;       // seconds they stand still after losing their vehicle
const STROLL_SPEED = 1.4;     // how fast they wander, in metres per second
const HURRY_SPEED = 3;        // how fast they get off the road
const ROAD_EDGE = 1.2;        // how far they stay from the road, in metres
const CLOTHES_COLORS = ["#4f8f6b", "#8a4fa3", "#d97b3a", "#e8e4da", "#3f6fb0", "#c25b78"];
const HAIR_COLORS = ["#2a1c14", "#5a3a22", "#a8763e", "#c9c4bb", "#111111"];

const STROLL_TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2];

let people = [];

function pickOne(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// walking.js calls this when the player takes a vehicle that had a driver.
function leaveDriverBehind(vehicle) {
  const door = findDoor(vehicle);
  if (door === null) return;
  const driver = makePerson(door.x, door.y, Math.atan2(vehicle.y - door.y, vehicle.x - door.x));
  driver.shirt = pickOne(CLOTHES_COLORS);
  driver.hair = pickOne(HAIR_COLORS);
  driver.waiting = SHOCK_TIME;
  people.push(driver);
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
  person.waiting = Math.max(0, (person.waiting || 0) - time);
  if (person.waiting > 0) {
    person.speed = 0;
    return;
  }

  // On the street? Then get off it before doing anything else.
  if (isOnStreet(person.x, person.y)) {
    if (!person.wayOff) person.wayOff = findWayOffStreet(person);
    const goal = person.wayOff;
    const direction = goal ? Math.atan2(goal.y - person.y, goal.x - person.x) : person.angle;
    // If a vehicle blocks the way for too long, squeeze past it.
    const vehicles = person.blockedTime > 2 ? [] : vehiclesToAvoid();
    const moved = walk(person, direction, HURRY_SPEED, time, STROLL_TURNS, vehicles);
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

  // Pick a new direction every few seconds, and stop for a rest sometimes.
  person.strollTime = (person.strollTime || 0) - time;
  if (person.strollTime <= 0) {
    person.strollTime = 3 + Math.random() * 6;
    person.heading = person.angle + (Math.random() - 0.5) * 2.5;
    if (Math.random() < 0.3) person.waiting = 1 + Math.random() * 2;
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
  for (const person of people) wander(person, time);
  people = people.filter((person) => distanceOffScreen(person.x, person.y) < 20);
}

// Everyone on foot who isn't the player.
function everyoneOnFoot() {
  return people.concat(officers);
}

// game.js calls this while the player is driving. People jump out of the way!
function dodgePlayer() {
  if (Math.abs(player.speed) < 0.5) return;
  for (const person of everyoneOnFoot()) {
    if (!vehiclesTouch(person, player)) continue;
    const rightX = -Math.sin(player.angle);
    const rightY = Math.cos(player.angle);
    const side = (person.x - player.x) * rightX + (person.y - player.y) * rightY >= 0 ? 1 : -1;
    for (const direction of [side, -side]) {
      const x = player.x + rightX * direction * (player.width / 2 + 1.2);
      const y = player.y + rightY * direction * (player.width / 2 + 1.2);
      if (!canStand(x, y, [])) continue;
      person.x = x;
      person.y = y;
      break;
    }
    person.stunned = 1; // officers.js uses this
    person.waiting = Math.max(person.waiting || 0, 1);
    person.wayOff = null;
  }
}
