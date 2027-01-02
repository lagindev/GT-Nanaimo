// This file runs the firefighters. When a vehicle catches fire, a fire truck drives there,
// and a firefighter gets out and sprays it with water.
// Be careful: one more hit before the fire is out, and the vehicle still blows up!

// ---------- Settings: change these numbers and see what happens! ----------

const MOST_FIRE_TRUCKS = 3;   // the most fire trucks that can be out fighting fires at one time (0 is none)
const FIRE_CALL_DELAY = 3;    // seconds a vehicle burns before someone calls the fire department
const SPRAY_TIME = 5;         // seconds of water it takes to put a fire out (twice as long for fuel tankers)
const HOSE_REACH = 5;         // how close the firefighter stands, in metres
const FIRE_TRUCK_GAP = 12;    // how far from the fire the truck parks, in metres
const FIRE_GIVE_UP = 60;      // seconds before a crew that can't reach the fire goes home

let fireCrews = [];           // each one is a truck, its firefighter, and the vehicle they're helping
let nextFireCallIn = 0;

// Is this vehicle burning, and standing still? One that's about to blow is too dangerous to go near.
function isOnFire(vehicle) {
  if (vehicle.isWreck || vehicle.isBoat || vehicle.onFoot || vehicle.fuse > 0 || Math.abs(vehicle.speed) > 1) return false;
  return vehicle.hits >= FIRE_HITS && !responders.includes(vehicle);
}

function isBeingHelped(vehicle) {
  return fireCrews.some((crew) => crew.fire === vehicle);
}

function callFireTruck(fire) {
  const crew = sendCrew(RESPONDER_TYPES[2], fire, FIRE_TRUCK_GAP, findWayTo(fire, 80)); // rescue.js
  if (crew === null) return;
  crew.vehicle.fightsFires = true;
  startOnFire(crew, fire);
  fireCrews.push(crew);
}

function startOnFire(crew, fire) {
  crew.fire = fire;
  crew.fireX = fire.x;
  crew.fireY = fire.y;
  crew.sprayed = 0;
  crew.isSpraying = false;
  crew.time = 0;
}

// Is there still a fire to fight? It may have blown up, or you may have driven off in it.
function isFireStillHere(crew) {
  const { fire } = crew;
  if (fire !== player && !allVehicles().includes(fire)) return false;
  return isOnFire(fire) && Math.hypot(fire.x - crew.fireX, fire.y - crew.fireY) < 15;
}

// Has the truck stopped close to the fire, or as close as the street goes?
function isParkedAtFire(vehicle) {
  if (hasArrived(vehicle)) return true; // rescue.js
  const end = vehicle.trail[vehicle.trail.length - 1];
  return Math.abs(vehicle.speed) < 1 && Math.hypot(end.x - vehicle.x, end.y - vehicle.y) < 6;
}

function updateFireCrew(crew, time) {
  const { vehicle, person, fire } = crew;
  crew.time += time;
  crew.isSpraying = false;
  if (!responders.includes(vehicle)) {
    loseTruck(crew); // rescue.js
    return;
  }
  const isHere = isFireStillHere(crew);

  // Still in the truck?
  if (person === null) {
    if (!isHere || crew.time > FIRE_GIVE_UP) goHome(crew);
    else if (isParkedAtFire(vehicle)) {
      letCrewOut(crew);
      vehicle.silent = true; // No need for the siren now.
    }
    return;
  }

  // Finished? Then help with another fire close by, or go back to the truck.
  if (!crew.returning && (!isHere || crew.time > FIRE_GIVE_UP)) {
    const next = allVehicles().find((other) => other !== fire && isOnFire(other) && !isBeingHelped(other) && Math.hypot(other.x - vehicle.x, other.y - vehicle.y) < 35);
    if (next) startOnFire(crew, next);
    else {
      crew.returning = true;
      crew.time = 0;
    }
    return;
  }
  if (crew.returning) {
    const isBack = distanceToVehicle(vehicle, person.x, person.y) < 1.2;
    if (isBack || crewReaches(crew, vehicle, 1, time)) goHome(crew);
    return;
  }

  // Run up to the fire, then spray it.
  if (distanceToVehicle(fire, person.x, person.y) > HOSE_REACH || isViewBlocked(person, fire, near.buildings)) {
    const direction = Math.atan2(fire.y - person.y, fire.x - person.x);
    walk(person, direction, CREW_SPEED, time, OFFICER_TURNS, crew.time > 15 ? [] : vehiclesToAvoid());
    return;
  }
  person.speed = 0;
  person.angle = Math.atan2(fire.y - person.y, fire.x - person.x);
  crew.isSpraying = true;
  const before = crew.sprayed;
  crew.sprayed += time;
  if (Math.floor(crew.sprayed / 0.3) > Math.floor(before / 0.3)) {
    playSpray(loudnessAt(fire)); // sound.js
    addSteam(fire);
  }
  if (crew.sprayed > SPRAY_TIME * (blastSize(fire) > 1 ? 2 : 1)) {
    fire.hits = SMOKE_HITS; // The fire is out, but it's still smoking and needs a repair shop.
    fire.burnTime = 0;
  }
}

function addSteam(fire) {
  const front = fire.length * 0.35;
  puffs.push({
    x: fire.x + Math.cos(fire.angle) * front + (Math.random() - 0.5),
    y: fire.y + Math.sin(fire.angle) * front + (Math.random() - 0.5),
    driftX: 0.8 + Math.random() * 0.8,
    driftY: -1 - Math.random() * 0.8,
    size: 1.1,
    color: "#f4f8f9",
    age: 0,
    life: 1.2 + Math.random() * 0.8,
  });
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second.
function updateFires(time) {
  if (isGameOver()) return;
  for (const crew of fireCrews) updateFireCrew(crew, time);
  fireCrews = fireCrews.filter((crew) => !crew.finished);

  // Your own car counts too. Stop, and they'll come and help.
  const vehicles = player.onFoot ? allVehicles() : allVehicles().concat(player);
  for (const vehicle of vehicles) vehicle.burnTime = isOnFire(vehicle) ? (vehicle.burnTime || 0) + time : 0;

  // Trucks that are on their way home count as well, so there are never too many.
  nextFireCallIn -= time;
  if (nextFireCallIn > 0 || responders.filter((responder) => responder.fightsFires).length >= MOST_FIRE_TRUCKS) return;
  const waiting = vehicles.filter(function (vehicle) {
    return vehicle.burnTime > FIRE_CALL_DELAY && !isBeingHelped(vehicle) && distanceOffScreen(vehicle.x, vehicle.y) < 60;
  });
  if (waiting.length === 0) return;
  nextFireCallIn = 2;
  // Whoever has been burning longest goes first.
  callFireTruck(waiting.reduce((best, vehicle) => (vehicle.burnTime > best.burnTime ? vehicle : best)));
}

// traffic.js calls this when the player jumps to a new place.
function stopFires() {
  fireCrews = [];
}

// ---------- Drawing ----------

// The hose runs along the ground from the truck to the firefighter, and water sprays onto the fire.
function drawHoses() {
  for (const { vehicle, person, fire, isSpraying, returning } of fireCrews) {
    if (person === null || returning) continue;
    const backX = vehicle.x - Math.cos(vehicle.angle) * vehicle.length * 0.3;
    const backY = vehicle.y - Math.sin(vehicle.angle) * vehicle.length * 0.3;
    pen.strokeStyle = "#d9b25a";
    pen.lineWidth = 0.22;
    pen.lineCap = "round";
    pen.beginPath();
    pen.moveTo(backX, backY);
    // The hose isn't tight, so it bends out to one side.
    const bendX = (backX + person.x) / 2 - (person.y - backY) * 0.2;
    const bendY = (backY + person.y) / 2 + (person.x - backX) * 0.2;
    pen.quadraticCurveTo(bendX, bendY, person.x, person.y);
    pen.stroke();
    if (!isSpraying) continue;

    // Drops of water fly toward the engine, and spread out on the way.
    const goalX = fire.x + Math.cos(fire.angle) * fire.length * 0.33;
    const goalY = fire.y + Math.sin(fire.angle) * fire.length * 0.33;
    for (let i = 0; i < 26; i++) {
      const share = (lightClock * 2.2 + i / 26) % 1; // 0 is at the nozzle and 1 is at the fire
      const spread = share * 0.9;
      const x = person.x + (goalX - person.x) * share + Math.sin(i * 7.3) * spread;
      const y = person.y + (goalY - person.y) * share + Math.cos(i * 4.1) * spread;
      dot(pen, x, y, 0.13 + share * 0.15, i % 3 === 0 ? "#ffffff" : "#8fd3f0"); // trees.js
    }
  }
}
