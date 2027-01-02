// This file runs the police officers who get out and chase you on foot.
// Each officer belongs to a police car (a "cruiser"), and goes back to it if you drive away.

// ---------- Settings: change these numbers and see what happens! ----------

const OFFICER_SPEED = 7;      // metres per second (your RUN_SPEED is in walking.js)
const GET_OUT_DISTANCE = 18;  // officers get out when they're this close to you, in metres
const GET_OUT_TIME = 1.5;     // seconds it takes an officer to get out and start running
const GRAB_DISTANCE = 1.4;    // how close an officer must be to grab you
const GRAB_TIME = 0.3;        // how many seconds they must stay that close
const GETAWAY_TIME = 1.5;     // you always get at least this long to drive off in a police car
const LOST_TIME = 4;          // a police car that's this many seconds out of view is replaced

const OFFICER_TURNS = [0, 0.4, 0.8, 1.2, 1.6, 2, -0.4, -0.8, -1.2, -1.6, -2];

let officers = [];            // officers who are on foot now

// ---------- Getting out and back in ----------

// Should this police car stop so its officer can get out?
function wantsOut(cruiser) {
  const place = knownPlace(); // hiding.js
  if (!place.onFoot || !isChaser(cruiser) || cruiser.empty) return false;
  const distance = Math.hypot(place.x - cruiser.x, place.y - cruiser.y);
  // Get out further away if something is blocking the car, such as a building or another police car.
  return distance < GET_OUT_DISTANCE || (distance < 60 && cruiser.stuck > 1);
}

function addOfficer(cruiser, door) {
  const officer = makePerson(door.x, door.y, cruiser.angle);
  officer.cruiser = cruiser;
  officer.isSwat = isSwat(cruiser); // they wear black
  officer.trail = cruiser.trail ? cruiser.trail.slice() : [{ x: player.x, y: player.y }];
  officer.wayBack = []; // where they've been, so they can find their car again
  officer.stuck = 0;
  officer.stunned = GET_OUT_TIME;
  officers.push(officer);
}

function letOfficerOut(cruiser) {
  const door = findDoor(cruiser);
  if (door === null) return;
  addOfficer(cruiser, door);
  cruiser.empty = true;
  cruiser.speed = 0;
  playDoor();
}

// The player has taken this police car. Its officer is left standing in the road.
function loseCruiser(cruiser) {
  let owner = officers.find((officer) => officer.cruiser === cruiser);
  if (!owner) {
    // The officer was still inside, so out they come!
    const door = findDoor(cruiser);
    if (door === null) return;
    addOfficer(cruiser, door);
    owner = officers[officers.length - 1];
  }
  owner.cruiser = null;
  owner.waiting = SHOCK_TIME;
  caughtTime = Math.min(caughtTime, BUSTED_AFTER - GETAWAY_TIME);
}

function getBackIn(officer) {
  officer.cruiser.empty = false;
  officer.cruiser.stuck = 0;
  officers = officers.filter((other) => other !== officer);
}

// ---------- Running ----------

function runAfterPlayer(officer, time) {
  // Remember the way back to the police car.
  const last = officer.wayBack[officer.wayBack.length - 1];
  if (!last || Math.hypot(officer.x - last.x, officer.y - last.y) > 2) {
    officer.wayBack.push({ x: officer.x, y: officer.y });
  }
  run(officer, chooseChaseTarget(officer, near.buildings, time), time);
}

function runToCruiser(officer, time) {
  const cruiser = officer.cruiser;
  if (distanceToVehicle(cruiser, officer.x, officer.y) < 1.2) {
    getBackIn(officer);
    return;
  }
  // Go straight there if we can. Otherwise, go back the way we came.
  let target = cruiser;
  const distance = Math.hypot(cruiser.x - officer.x, cruiser.y - officer.y);
  if (distance > 40 || !isClearTo(officer, cruiser, near.buildings)) {
    while (officer.wayBack.length > 1) {
      const next = officer.wayBack[officer.wayBack.length - 1];
      if (Math.hypot(next.x - officer.x, next.y - officer.y) > 1.5) break;
      officer.wayBack.pop();
    }
    target = officer.wayBack[officer.wayBack.length - 1] || cruiser;
  }
  run(officer, target, time);
}

function run(officer, target, time) {
  const direction = Math.atan2(target.y - officer.y, target.x - officer.x);
  // After being stuck for a while, climb over any vehicles in the way.
  const vehicles = officer.stuck > 1.5 ? [] : vehiclesToAvoid();
  // Stop beside the player's door, instead of running into the car.
  if (target === player && !player.onFoot && distanceToVehicle(player, officer.x, officer.y) < 1) return;
  const x = officer.x;
  const y = officer.y;
  const distance = Math.hypot(target.x - x, target.y - y);
  walk(officer, direction, Math.min(OFFICER_SPEED, distance / time), time, OFFICER_TURNS, vehicles);
  // Are we getting closer? If not, try going around the other side.
  const closer = distance - Math.hypot(target.x - officer.x, target.y - officer.y);
  if (closer < OFFICER_SPEED * time * 0.2) {
    officer.stuck += time;
    if (officer.stuck > 3) {
      officer.stuck = 0;
      officer.side = -officer.side;
    }
  } else {
    officer.stuck = Math.max(0, officer.stuck - time);
  }
}

// ---------- Every moment ----------

// chase.js calls this about 60 times a second.
function updateOfficers(time) {
  if (isGameOver()) return;
  for (const cruiser of responders) {
    if (wantsOut(cruiser) && Math.abs(cruiser.speed) < 1 && cruiser.stunned <= 0) letOfficerOut(cruiser);
  }

  // Officers only go back to their cars once you drive off.
  const place = knownPlace();
  const drivingOff = !place.onFoot && Math.abs(place.speed) > BUSTED_SPEED;
  for (const officer of officers) {
    if (officer.cruiser && !responders.includes(officer.cruiser)) officer.cruiser = null;
    officer.stunned = Math.max(0, officer.stunned - time);
    officer.speed = 0;
    if (officer.stunned > 0) continue;
    // Officers who lost their car give up, unless they see you on foot again.
    if (!canCatchPlayer(officer)) wander(officer, time);
    else if (isChasing() && !drivingOff) runAfterPlayer(officer, time);
    else runToCruiser(officer, time);
  }

  officers = officers.filter(function (officer) {
    const off = distanceOffScreen(officer.x, officer.y);
    if (officer.cruiser && off > 20 && !(isChasing() && place.onFoot)) {
      getBackIn(officer); // Nobody can see, so skip the long walk.
      return false;
    }
    return officer.cruiser !== null || off < 20;
  });

  // If a police car has lost you, another one takes over from somewhere closer.
  for (const cruiser of responders) {
    const isLost = isChasing() && !isHidden() && isChaser(cruiser) && !cruiser.empty && !isBlocking(cruiser) && distanceOffScreen(cruiser.x, cruiser.y) > 15;
    cruiser.lostTime = isLost ? (cruiser.lostTime || 0) + time : 0;
  }
  const lost = responders.filter((cruiser) => cruiser.lostTime > LOST_TIME);
  responders = responders.filter((cruiser) => !lost.includes(cruiser));
  // It's really the same car catching up, so the next one keeps its damage.
  for (const cruiser of lost) {
    if (cruiser.hits > 0) (isSwat(cruiser) ? swatDamage : damagedPolice).push({ hits: cruiser.hits, dents: cruiser.dents });
  }
  // Don't call more than your stars allow.
  const missing = carsForStars(wantedLevel) - responders.filter(isPoliceChaser).length;
  const lostPolice = lost.filter((cruiser) => !isSwat(cruiser)).length; // swat.js sends its own
  if (lostPolice > 0) backupsToSend = Math.max(0, Math.min(backupsToSend + lostPolice, missing));
}

// Officers whose car was taken can't stop you while you're driving.
function canCatchPlayer(officer) {
  if (officer.cruiser) return true;
  return isChasing() && player.onFoot && !(officer.waiting > 0);
}

// Is an officer close enough to grab the player?
function officerIsWithin(distance) {
  return officers.some(function (officer) {
    return canCatchPlayer(officer) && officer.stunned <= 0 && Math.hypot(player.x - officer.x, player.y - officer.y) < distance;
  });
}
