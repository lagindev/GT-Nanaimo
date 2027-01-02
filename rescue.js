// This file runs the rescue after a pedestrian gets squished.
// An ambulance and a fire truck race to the scene, and their crews get out to help.

// ---------- Settings: change these numbers and see what happens! ----------

const RESCUE_DELAY = 3;       // seconds before the ambulance sets out (the fire truck is a bit later)
const HELP_TIME = 5;          // seconds the paramedic needs to help the patient
const PATIENT_PATIENCE = 60;  // if nobody comes after this many seconds, they get up by themselves
const CREW_SPEED = 4;         // how fast the crew runs, in metres per second
const RESCUE_RANGE = 400;     // the rescue is forgotten once it's this far off the screen

let patients = [];            // squished pedestrians, waiting for help
let rescue = null;            // the rescue that's happening now, if there is one

// ---------- Squished! ----------

// people.js calls this when the player hits someone at speed.
function squish(person) {
  people = people.filter((other) => other !== person);
  person.speed = 0;
  person.time = 0;
  patients.push(person);
  playSquish();
  wantedToMax();
  countSquish(); // swat.js
  if (rescue === null) startRescue(person);
}

function getUp(patient) {
  patients = patients.filter((other) => other !== patient);
  patient.waiting = 2;
  patient.jumping = 0;
  patient.noticed = 0;
  people.push(patient);
}

// ---------- Sending help ----------

function startRescue(patient) {
  rescue = { patient: patient, done: false, helpTime: 0, crews: [], calls: [] };
  // "gap" is how far from the patient each one parks, in metres.
  rescue.calls.push({ type: RESPONDER_TYPES[1], gap: 7, wait: RESCUE_DELAY, trail: findWayTo(patient, 80) });
  rescue.calls.push({ type: RESPONDER_TYPES[2], gap: 13, wait: RESCUE_DELAY + 2, trail: findWayTo(patient, 80) });
}

function sendRescuer(call) {
  // If the start of the route has come into view, look for another one.
  let trail = call.trail;
  if (!trail || distanceOffScreen(trail[0].x, trail[0].y) < 10) trail = findWayTo(rescue.patient, 80) || trail;
  const crew = sendCrew(call.type, rescue.patient, call.gap, trail);
  if (crew === null) return false;
  rescue.crews.push(crew);
  return true;
}

// Send an ambulance or fire truck along this route. fires.js uses this too. The answer is null if there's no way there.
function sendCrew(type, place, gap, trail) {
  if (!trail || trail.length < 4) return null;
  const angle = Math.atan2(trail[3].y - trail[0].y, trail[3].x - trail[0].x);
  const vehicle = newResponder(type, trail[0].x, trail[0].y, angle);
  joinChase(vehicle, trail.slice());
  vehicle.scene = { x: place.x, y: place.y, gap: gap };
  responders.push(vehicle);
  return { vehicle: vehicle, person: null, time: 0, arrived: false };
}

// ---------- At the scene ----------

function hasArrived(vehicle) {
  const distance = Math.hypot(vehicle.scene.x - vehicle.x, vehicle.scene.y - vehicle.y);
  if (Math.abs(vehicle.speed) > 1) return false;
  return distance < vehicle.scene.gap + 3 || (distance < 60 && vehicle.stuck > 2);
}

function letCrewOut(crew) {
  const door = findDoor(crew.vehicle);
  if (door === null) return;
  const isMedic = crew.vehicle.type.name === "ambulance";
  crew.person = makePedestrian(door.x, door.y, crew.vehicle.angle);
  crew.person.shirt = isMedic ? "#f4f6f7" : "#e0a52b";
  crew.person.hair = isMedic ? "#e0662b" : "#c81e1e"; // paramedic's cap, or firefighter's helmet
  crew.vehicle.empty = true;
  crew.vehicle.speed = 0;
  crew.time = 0;
  playDoor();
}

// Run toward a place. The answer is true once they're there, or if it's taking too long.
function crewReaches(crew, place, distance, time) {
  const person = crew.person;
  const gap = Math.hypot(place.x - person.x, place.y - person.y);
  person.speed = 0;
  if (gap < distance || crew.time > 15) return true;
  const direction = Math.atan2(place.y - person.y, place.x - person.x);
  walk(person, direction, CREW_SPEED, time, OFFICER_TURNS, crew.time > 6 ? [] : vehiclesToAvoid());
  return false;
}

function goHome(crew) {
  crew.vehicle.empty = false;
  crew.vehicle.scene = null;
  crew.vehicle.leaving = true;
  crew.vehicle.stuck = 0;
  crew.vehicle.age = LONGEST_TRIP;
  crew.finished = true;
}

// The player took their vehicle! Now they have to walk.
function loseTruck(crew) {
  if (crew.person) {
    crew.person.waiting = SHOCK_TIME;
    people.push(crew.person);
  }
  crew.finished = true;
}

function updateCrew(crew, time) {
  const vehicle = crew.vehicle;
  crew.time += time;
  if (!responders.includes(vehicle)) {
    loseTruck(crew);
    return;
  }
  if (crew.person === null) {
    if (rescue.done || crew.time > 45) goHome(crew);
    else if (hasArrived(vehicle)) letCrewOut(crew);
    return;
  }
  if (rescue.done) {
    // Back to the vehicle, and drive away.
    if (!crew.returning) {
      crew.returning = true;
      crew.time = 0;
    }
    const isBack = distanceToVehicle(vehicle, crew.person.x, crew.person.y) < 1.2;
    if (isBack || crewReaches(crew, vehicle, 1, time)) goHome(crew);
    return;
  }
  const isMedic = vehicle.type.name === "ambulance";
  crew.arrived = crew.arrived || crewReaches(crew, rescue.patient, isMedic ? 1.2 : 2.8, time);
  if (crew.arrived) crew.person.speed = 0;
  if (crew.arrived && isMedic) {
    rescue.helpTime += time;
    if (rescue.helpTime > HELP_TIME) {
      patients = patients.filter((other) => other !== rescue.patient); // into the ambulance they go
      rescue.done = true;
    }
  }
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second.
function updateRescue(time) {
  if (isGameOver()) return;
  for (const patient of patients) {
    patient.time += time;
    const beingHelped = rescue !== null && rescue.patient === patient && rescue.helpTime > 0;
    if (patient.time > PATIENT_PATIENCE && !beingHelped) getUp(patient);
  }
  patients = patients.filter((patient) => distanceOffScreen(patient.x, patient.y) < RESCUE_RANGE);

  if (rescue === null) {
    // One rescue at a time. If someone else is waiting, help them next.
    const next = patients.find((patient) => distanceOffScreen(patient.x, patient.y) < 60);
    if (next) startRescue(next);
    return;
  }
  if (!patients.includes(rescue.patient)) rescue.done = true;

  rescue.calls = rescue.calls.filter(function (call) {
    call.wait -= time;
    if (rescue.done) return false;
    if (call.wait > 0) return true;
    if (sendRescuer(call)) return false;
    call.wait = 2; // no way there right now, so try again soon
    return true;
  });
  for (const crew of rescue.crews) updateCrew(crew, time);
  rescue.crews = rescue.crews.filter((crew) => !crew.finished);
  if (rescue.done && rescue.crews.length === 0) rescue = null;
}

function stopRescue() {
  patients = [];
  rescue = null;
}

// Paramedics and firefighters who are out of their vehicles.
function crewOnFoot() {
  const crews = rescue === null ? fireCrews : rescue.crews.concat(fireCrews); // fires.js
  return crews.filter((crew) => crew.person !== null).map((crew) => crew.person);
}

// ---------- Drawing ----------

// Flat as a pancake, with stars spinning around their head.
function drawPatient(patient) {
  pen.save();
  pen.translate(patient.x, patient.y);
  pen.rotate(patient.angle);
  pen.scale(PERSON_SIZE, PERSON_SIZE);
  pen.strokeStyle = patient.shirt;
  pen.lineWidth = 0.26;
  pen.lineCap = "round";
  for (const [x, y] of [[-0.95, -0.5], [-0.95, 0.5], [0.45, -0.95], [0.45, 0.95]]) {
    pen.beginPath(); // arms and legs, spread out like a starfish
    pen.moveTo(0, 0);
    pen.lineTo(x, y);
    pen.stroke();
  }
  pen.fillStyle = patient.shirt;
  pen.beginPath();
  pen.ellipse(0, 0, 0.6, 0.48, 0, 0, Math.PI * 2);
  pen.fill();
  pen.fillStyle = patient.hair;
  pen.beginPath();
  pen.ellipse(0.8, 0, 0.34, 0.42, 0, 0, Math.PI * 2);
  pen.fill();
  pen.fillStyle = "#ffd23c";
  for (let i = 0; i < 4; i++) {
    const angle = lightClock * 4 + (i / 4) * Math.PI * 2;
    drawStar(0.8 + Math.cos(angle) * 0.75, Math.sin(angle) * 0.75, 0.19);
  }
  pen.restore();
}

function drawStar(x, y, size) {
  pen.beginPath();
  for (let i = 0; i < 10; i++) {
    const reach = i % 2 === 0 ? size : size * 0.45;
    const angle = (i / 10) * Math.PI * 2;
    pen.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
  }
  pen.closePath();
  pen.fill();
}
