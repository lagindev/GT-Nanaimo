// This file lets the player get out, walk around, and get into other vehicles.
// "player" (in game.js) is whatever you control: a vehicle, or a person on foot.

// ---------- Settings: change these numbers and see what happens! ----------

const WALK_SPEED = 3;         // metres per second
const RUN_SPEED = 6.5;        // your speed while holding Shift (OFFICER_SPEED is in officers.js)
const TURN_SPEED = 9;         // how quickly you turn on foot (bigger is snappier)
const RUN_POINTER = 220;      // you run when the mouse is this many pixels away from you
const EXIT_SPEED = 6;         // you can only get out when you're slower than this (6 is about 22 km/h)
const HEAD_START = 1.5;       // seconds after getting out when officers can't grab you
const HEAD_START_WAIT = 10;   // seconds before you can have another head start
const ENTER_SPEED = 4;        // you can only get into vehicles slower than this
const ENTER_DISTANCE = 3;     // how close you must be to get in, in metres
const SHIRT_COLOR = "#ffd23c";
const PERSON_SIZE = 1.5;      // people are drawn bigger than real life, so you can see them
const SQUEEZE_PATIENCE = 15;  // seconds before a stuck driver scrapes past it anyway
const PASS_PATIENCE = 2;      // seconds before drivers go around a vehicle you left on the road

const hintBox = document.getElementById("hint");

let parked = [];              // vehicles you've left behind, and the empty cars in parking lots (see lots.js)
let lastCar = null;           // the vehicle you got out of most recently (the mini-map shows it)

let headStart = 0;            // counts down after you get out
let nextHeadStartIn = 0;

// ---------- Moving on foot ----------

function makePerson(x, y, angle) {
  return { onFoot: true, x: x, y: y, angle: angle, speed: 0, length: 0.7, width: 0.7, steps: 0, side: 1, heading: null };
}

// Every vehicle there is, except the one you're driving.
function allVehicles() {
  return responders.concat(traffic, parked);
}

// Could a person stand here?
function canStand(x, y, vehicles) {
  const person = { x: x, y: y, angle: 0, length: 0.7, width: 0.7 };
  return !hasCrashed(person) && !isDeepWater(x, y) && !vehicles.some((vehicle) => vehiclesTouch(vehicle, person));
}

// Take a small step. If something is in the way, try to slide around it.
// "turns" is a list of directions to try, compared with the one we want.
// "isForbidden" is only for people who must stay off the street (see people.js).
function walk(person, direction, speed, time, turns, vehicles, isForbidden) {
  // Ignore anything we're already touching, so nobody gets stuck.
  const nearby = vehicles.filter(function (vehicle) {
    return Math.hypot(vehicle.x - person.x, vehicle.y - person.y) < 9 && !vehiclesTouch(vehicle, person);
  });
  const isAllowed = person === player ? canWalkOrSwim : canStand; // swimming.js
  if (isInWire(person)) speed = Math.min(speed, WIRE_SPEED / 2); // barriers.js
  for (const turn of turns) {
    const angle = direction + turn * person.side;
    const x = person.x + Math.cos(angle) * speed * time;
    const y = person.y + Math.sin(angle) * speed * time;
    if (isAllowed(x, y, nearby) && !(isForbidden && isForbidden(x, y))) {
      person.x = x;
      person.y = y;
      person.angle = angle;
      person.speed = speed;
      person.steps += speed * time; // draws the feet moving, and times the footsteps
      return true;
    }
  }
  person.speed = 0;
  return false;
}

// Which way does the player want to go, and are they running?
// The answer is null if they're standing still.
function chooseWalk() {
  const right = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
  const down = (keys.ArrowDown || keys.KeyS ? 1 : 0) - (keys.ArrowUp || keys.KeyW ? 1 : 0);
  const shift = keys.ShiftLeft || keys.ShiftRight;
  if (right !== 0 || down !== 0) return { direction: Math.atan2(down, right), running: shift };

  // With the mouse, walk toward the pointer. The player is always in the middle of the screen.
  const gapX = pointer.x - canvas.width / 2;
  const gapY = pointer.y - canvas.height / 2;
  const distance = Math.hypot(gapX, gapY);
  if (!pointer.held || distance < 20) return null;
  return { direction: Math.atan2(gapY, gapX), running: shift || distance > RUN_POINTER };
}

// game.js calls this instead of driving, while the player is on foot.
function updateWalking(time) {
  const choice = chooseWalk();
  const swimming = isSwimming(); // swimming.js
  const running = choice !== null && choice.running && !swimming;

  if (choice === null) {
    player.speed = 0;
    player.heading = null;
  } else {
    // Turn smoothly, so you curve through every direction in between.
    // When starting off, or turning right around, go that way immediately.
    const turn = player.heading === null ? Math.PI : turnBetween(player.heading, choice.direction);
    const mostTurn = TURN_SPEED * time;
    if (Math.abs(turn) > 2.2 || Math.abs(turn) <= mostTurn) player.heading = choice.direction;
    else player.heading += Math.sign(turn) * mostTurn;

    const before = player.steps;
    const speed = swimming ? SWIM_SPEED : running ? RUN_SPEED : WALK_SPEED;
    const obstacles = swimming ? allVehicles().concat(boats) : allVehicles();
    walk(player, player.heading, speed, time, [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2], obstacles);
    // Play a sound each time a foot lands, or an arm pulls through the water. Running takes longer steps.
    const stepLength = running ? 2 : 1.3;
    if (Math.floor(player.steps / stepLength) > Math.floor(before / stepLength)) {
      if (swimming) playStroke();
      else playFootstep(running);
    }
  }

  updateSound(0, false, false, false);
  const road = findRoad(player.x, player.y);
  streetBox.textContent = road && road.name ? road.name : swimming ? "In the water" : "Nanaimo";
  speedBox.textContent = swimming ? "Swimming" : running && player.speed > 0 ? "Running" : "On foot";
}

// ---------- Getting in and out ----------

// Find a free place to stand beside a vehicle: the driver's door first, then the other sides.
// The answer is null if there's no room.
function findDoor(vehicle) {
  const cos = Math.cos(vehicle.angle);
  const sin = Math.sin(vehicle.angle);
  const side = vehicle.width / 2 + 0.7;
  const end = vehicle.length / 2 + 0.7;
  const others = allVehicles().concat(player).filter((other) => other !== vehicle);
  for (const [ahead, across] of [[0.5, -side], [0.5, side], [-end, 0], [end, 0]]) {
    const x = vehicle.x + cos * ahead - sin * across;
    const y = vehicle.y + sin * ahead + cos * across;
    if (canStand(x, y, others)) return { x, y };
  }
  return null;
}

// How far is this place from the nearest edge of a vehicle?
function distanceToVehicle(vehicle, x, y) {
  const cos = Math.cos(vehicle.angle);
  const sin = Math.sin(vehicle.angle);
  const ahead = Math.abs((x - vehicle.x) * cos + (y - vehicle.y) * sin) - vehicle.length / 2;
  const across = Math.abs(-(x - vehicle.x) * sin + (y - vehicle.y) * cos) - vehicle.width / 2;
  return Math.hypot(Math.max(0, ahead), Math.max(0, across));
}

// Which vehicle could the player get into right now? The answer is null if there isn't one.
function findRide() {
  let best = null;
  let nearest = ENTER_DISTANCE;
  for (const vehicle of allVehicles().concat(boats)) {
    if (vehicle.isWreck || vehicle.fuse > 0) continue; // Nobody wants to get into that!
    const distance = distanceToVehicle(vehicle, player.x, player.y);
    if (distance < nearest && Math.abs(vehicle.speed) < ENTER_SPEED) {
      best = vehicle;
      nearest = distance;
    }
  }
  return best;
}

function isPoliceCar(vehicle) {
  return vehicle.type !== undefined && vehicle.type.name === "police";
}

// game.js calls this when the player presses E.
function getInOrOut() {
  if (splashTime > 0 || trip || isGameOver()) return;
  if (player.onFoot) {
    const ride = findRide();
    const stop = stopHere(ride); // metro.js
    if (stop) enterStation(stop);
    else if (ride && ride.isBoat) takeBoat(ride); // boats.js
    else if (ride) getIn(ride);
  } else if (player.isBoat) {
    if (leaveBoat()) giveHeadStart();
  } else {
    getOut();
  }
}

function getOut() {
  if (Math.abs(player.speed) > EXIT_SPEED) return;
  const door = findDoor(player);
  if (door === null) return;
  player.speed = 0;
  player.braking = false;
  parked.push(player);
  lastCar = player;
  giveHeadStart();
  player = makePerson(door.x, door.y, player.angle - Math.PI / 2);
  playDoor();
}

// Officers can't grab you for a moment after you get out.
function giveHeadStart() {
  if (nextHeadStartIn > 0) return;
  headStart = HEAD_START;
  nextHeadStartIn = HEAD_START_WAIT; // so you can't hop in and out to stay safe forever
}

function getIn(vehicle) {
  const wasSeen = isChasing() && !isHidden() && canPoliceSeeYou(); // hiding.js
  const isParked = parked.includes(vehicle);
  parked = parked.filter((other) => other !== vehicle);
  traffic = traffic.filter((other) => other !== vehicle);
  responders = responders.filter((other) => other !== vehicle);

  if (isParked) {
    player = vehicle;
    vehicle.spot = null; // It isn't in a parking lot spot any more.
    if (vehicle.driverInside) letDriverOut(vehicle); // ramming.js
  } else {
    // Keep how it looks, but forget everything about its old driver.
    player = {
      x: vehicle.x,
      y: vehicle.y,
      angle: vehicle.angle,
      speed: vehicle.speed,
      length: vehicle.length,
      width: vehicle.width,
      color: vehicle.color,
      isTruck: vehicle.isTruck,
      kind: vehicle.kind, // what sort of work vehicle it is, if it's one (see trucks.js)
      type: vehicle.type,
      hits: vehicle.hits || 0, // It keeps any damage it already had.
      dents: vehicle.dents || [],
    };
  }
  if (!hasCrashed(player) && findRoad(player.x, player.y)) {
    safe = { x: player.x, y: player.y, angle: player.angle };
  }
  playDoor();
  if (wasSeen) knownCars.add(player); // They watched you get in, so it's no disguise.
  if (isPoliceCar(vehicle)) {
    if (!isParked) loseCruiser(vehicle); // officers.js leaves its officer behind
    wantedToMax();
  } else if (!isParked && !vehicle.empty) {
    leaveDriverBehind(vehicle);
  }
}

// Start again in the red car, such as after being busted.
function startOver(place) {
  parked = [];
  emptyLots(); // lots.js
  returnBoats(); // boats.js
  lastCar = null;
  player = redCar;
  redCar.isWreck = false;
  repairVehicle(redCar);
  redCar.hits = place.hits || 0; // A saved game remembers the damage.
  for (let i = 0; i < redCar.hits; i++) addDent(redCar, 20);
  cookedTime = 0;
  splashTime = 0;
  trip = null; // metro.js
  stamina = SWIM_TIME; // swimming.js
  puffs = [];
  explosions = [];
  putCar(place);
}

// Forget vehicles that are far away, but always keep the red car and the last one you drove.
function updateParked(time) {
  headStart = Math.max(0, headStart - time);
  nextHeadStartIn = Math.max(0, nextHeadStartIn - time);
  updateLots(time); // lots.js
  parked = parked.filter(function (vehicle) {
    if (vehicle.isWreck) return distanceOffScreen(vehicle.x, vehicle.y) < 20;
    return vehicle === redCar || vehicle === lastCar || distanceOffScreen(vehicle.x, vehicle.y) < 150;
  });
  showHint();
}

function showHint() {
  const ride = player.onFoot ? findRide() : null;
  let hint = damageHint(); // repairs.js
  const isUrgent = player.fuse > 0 || isInDanger();
  if (isUrgent) {
    // Nothing matters more than getting away!
  } else if (stopHere(ride)) {
    hint = "Press E to take the Metro"; // metro.js
  } else if (ride) {
    hint = ride.isBoat ? "Press E to take the " + ride.kind.name : isSwat(ride) ? "Press E to take the SWAT truck (5 stars!)" : isPoliceCar(ride) ? "Press E to take the police car (5 stars!)" : isTaxi(ride) ? "Press E to take the taxi" : "Press E to get in";
  } else if (gasHint() !== "") {
    hint = gasHint(); // fuel.js
  } else if (player.isBoat && canClimbOut && caughtTime <= 0) {
    hint = "Press E to climb out";
  } else if (player.isBoat && Math.abs(player.speed) < 1 && caughtTime <= 0) {
    hint = "Press E to jump in (you can only swim about " + Math.round((stamina * SWIM_SPEED) / 10) * 10 + " metres!)";
  } else if (caughtTime > 0) {
    // The player has stopped too close to the police.
    hint = player.onFoot ? "You're about to be busted! Run!" : "You're about to be busted! Drive away, or press E and run!";
  } else if (hint === "") {
    hint = taxiHint(); // taxis.js
  }
  hintBox.hidden = hint === "" || trip !== null || isGameOver();
  hintBox.textContent = hint;
}

// ---------- Traffic going around the vehicles you leave on the road ----------

// traffic.js asks this how fast a driver may go. It also decides when to go around.
function passParked(vehicle, speed, time) {
  const dx = Math.cos(vehicle.angle);
  const dy = Math.sin(vehicle.angle);
  // Finished going around it?
  if (vehicle.passing) {
    const other = vehicle.passing.around;
    const ahead = (other.x - vehicle.x) * dx + (other.y - vehicle.y) * dy;
    if (!parked.includes(other) || ahead < -(other.length + vehicle.length) / 2 - 1) vehicle.passing = null;
  }

  let waiting = false;
  for (const other of parked) {
    if (other.spot) continue; // Cars in parking lots aren't in the way.
    if (vehicle.passing && vehicle.passing.around === other) {
      // Creep along until we've moved over, then drive past slowly.
      speed = Math.min(speed, Math.abs(vehicle.shift - vehicle.passing.shift) > 0.2 ? 1.5 : 5);
      continue;
    }
    const safeSpeed = safeSpeedBehind(vehicle, other);
    speed = Math.min(speed, safeSpeed);
    if (safeSpeed > 1) continue;
    waiting = true;
    if (vehicle.parkedWait > PASS_PATIENCE && !isOncoming(vehicle)) {
      // Move over just enough to clear it, on whichever side is closer.
      const side = -(other.x - vehicle.x) * dy + (other.y - vehicle.y) * dx;
      const turned = Math.abs(Math.sin(other.angle - vehicle.angle));
      const across = other.width * Math.sqrt(1 - turned * turned) + other.length * turned;
      const needed = (vehicle.width + across) / 2 + (vehicle.isTruck ? 1 : 0.6); // long trucks need more room
      vehicle.passing = { around: other, shift: vehicle.shift + (side >= -0.3 ? side - needed : side + needed) };
    }
  }
  vehicle.parkedWait = waiting ? (vehicle.parkedWait || 0) + time : 0;
  return speed;
}

// Is someone coming the other way, too close to pull out?
function isOncoming(vehicle) {
  const dx = Math.cos(vehicle.angle);
  const dy = Math.sin(vehicle.angle);
  return traffic.some(function (other) {
    const ahead = (other.x - vehicle.x) * dx + (other.y - vehicle.y) * dy;
    const sideways = Math.abs(-(other.x - vehicle.x) * dy + (other.y - vehicle.y) * dx);
    return Math.cos(other.angle - vehicle.angle) < -0.5 && other.speed > 0.5 && ahead > 0 && ahead < 45 && sideways < 6;
  });
}

// ---------- Drawing ----------

// A person from above: two feet, shoulders, then a head.
function drawPerson(person, shirt, hat) {
  const swing = person.speed > 0 ? Math.sin(person.steps * 2.4) * 0.35 : 0;
  pen.save();
  pen.translate(person.x, person.y);
  pen.rotate(person.angle);
  pen.scale(PERSON_SIZE, PERSON_SIZE);
  pen.fillStyle = "#1c2830";
  pen.fillRect(swing - 0.2, -0.32, 0.45, 0.24);
  pen.fillRect(-swing - 0.2, 0.08, 0.45, 0.24);
  pen.fillStyle = shirt;
  pen.strokeStyle = "#1f2d28";
  pen.lineWidth = 0.08;
  pen.beginPath();
  pen.ellipse(0, 0, 0.3, 0.58, 0, 0, Math.PI * 2);
  pen.fill();
  pen.stroke();
  pen.fillStyle = hat;
  pen.beginPath();
  pen.arc(0.05, 0, 0.27, 0, Math.PI * 2);
  pen.fill();
  pen.stroke();
  pen.restore();
}

function drawPeople() {
  patients.forEach(drawPatient);
  for (const person of people.concat(crewOnFoot())) {
    drawPerson(person, person.shirt, person.hair);
    if (person.taxi || person.isCustomer) drawWave(person); // taxis.js
  }
  for (const officer of officers) drawPerson(officer, officer.isSwat ? "#14181b" : "#1f3f7a", officer.isSwat ? "#3b444b" : "#101a2b");
  if (isSwimming()) drawSwimmer(); // swimming.js
  else if (player.onFoot) drawPerson(player, SHIRT_COLOR, "#5a3a22");
}
