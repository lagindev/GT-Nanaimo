// This file runs the taxis. Drivers pick up people who wave at them, and drop them off somewhere else.
// The light on the roof is on when a taxi is free, and off when someone is riding in it.
// Take a taxi yourself and press T, and you can earn money driving people around.

// ---------- Settings: change these numbers and see what happens! ----------

const TAXI_SHARE = 0.12;      // 0.12 means 12 out of every 100 vehicles are taxis (0 is none)
const TAXI_NIGHT_SHARE = 0.45; // the same, at night, when most other drivers are in bed
const TAXI_BUSY = 0.4;        // how many taxis already have a rider when they appear (0.4 is 40 out of 100)
const TAXI_LOOK_AHEAD = 65;   // how far ahead drivers look for someone to pick up, in metres
const TAXI_RIDE_TIME = 25;    // the shortest ride, in seconds (some take twice as long)
const TAXI_CURB_TIME = 2;     // the shortest time a taxi waits at the curb, in seconds
const TAXI_PATIENCE = 30;     // seconds before a driver gives up on a stop

// Your own taxi job.
const START_MONEY = 100;      // how many dollars you have in a new game
const PICKUP_NEAR = 80;       // your next passenger is at least this far away, in metres
const PICKUP_FAR = 350;       // and at most this far
const DROP_NEAR = 600;        // the same, for where they want to go
const DROP_FAR = 2000;
const TAXI_STOP_DISTANCE = 9; // how close you must stop, in metres
const FARE_START = 5;         // every ride costs this many dollars...
const FARE_PER_KM = 10;       // ...plus this many for each kilometre
const TAXI_PACE = 15;         // a good driver averages this many metres per second (15 is 54 km/h)
const TAXI_NIGHT_PACE = 19.5; // the same, at night, when the roads are empty (19.5 is 70 km/h)
const TAXI_EXTRA_TIME = 15;   // extra seconds to get there
const CRASH_TIP_LOSS = 0.25;  // each crash takes away this much of your tip (0.25 is a quarter)
const STAR_TIP_LOSS = 0.25;   // the same, for each wanted star you get with a passenger in the car
const LATE_TIP_TIME = 30;     // once you're out of time, the tip takes this many seconds to run down to nothing

const TAXI = { name: "taxi", length: 4.7, width: 1.9, draw: drawTaxi, colors: ["#f7c31b"] };
const LIT_COLOR = "#fff3a8";

const moneyBox = document.getElementById("money");
const taxiBox = document.getElementById("taxi");

let money = START_MONEY;      // repairs.js and fuel.js take some of this when you buy something
let taxiJob = null;           // your taxi job, or null when you aren't working
let taxiNews = null;          // a message that stays up for a few seconds: { text, time }

function isTaxi(vehicle) {
  return vehicle.kind === TAXI;
}

// traffic.js calls this to turn a plain vehicle into a taxi.
function makeTaxi(vehicle) {
  makeWorkVehicle(vehicle, TAXI); // trucks.js
  vehicle.lane = 9; // always the lane closest to the sidewalk, however many there are
  vehicle.nextFare = 1 + Math.random() * 5; // seconds until the driver starts looking for someone
  vehicle.curbStop = null; // where the driver is about to stop, and who for
  vehicle.rider = null;
  if (Math.random() < TAXI_BUSY) {
    vehicle.rider = makePedestrian(0, 0, 0); // people.js
    vehicle.rideTime = Math.random() * TAXI_RIDE_TIME * 2;
  }
}

// ---------- Getting in and out of a taxi ----------

// Walk up to a taxi. The answer is true once they're close enough to get in.
function walkToTaxi(person, taxi, time) {
  person.onStreet = isOnStreet(person.x, person.y);
  if (distanceToVehicle(taxi, person.x, person.y) < 0.9) return true;
  const direction = Math.atan2(taxi.y - person.y, taxi.x - person.x);
  walk(person, direction, HURRY_SPEED, time, STROLL_TURNS, vehiclesToAvoid());
  return false;
}

function getInTaxi(person, taxi) {
  people = people.filter((other) => other !== person);
  person.taxi = null;
  person.crossing = null;
  taxi.rider = person;
}

// Put the rider on the sidewalk side, or wherever there's room. The answer is false if there isn't any.
function letRiderOut(taxi, isRunning) {
  const person = taxi.rider;
  const cos = Math.cos(taxi.angle);
  const sin = Math.sin(taxi.angle);
  const across = taxi.width / 2 + 0.7;
  let door = { x: taxi.x - cos * 0.6 - sin * across, y: taxi.y - sin * 0.6 + cos * across };
  if (!canStand(door.x, door.y, allVehicles().filter((other) => other !== taxi))) door = findDoor(taxi);
  if (door === null) return false;
  taxi.rider = null;
  const away = Math.atan2(door.y - taxi.y, door.x - taxi.x);
  Object.assign(person, { x: door.x, y: door.y, angle: away, speed: 0, scared: 0, jumping: 0, waiting: 0, isCustomer: false });
  if (isRunning) scareOff(person, away); // people.js
  people.push(person);
  return true;
}

// ---------- Taxi drivers in traffic ----------

// Is this a sensible place to stop? "at" is how far along the driver's route it is.
// Corners, traffic lights and crosswalks aren't.
function isGoodStop(taxi, at) {
  const path = taxi.path;
  if (at > taxi.planned - 15) return false;
  for (let k = taxi.stepIndex; k < path.length; k++) {
    const { step } = path[k];
    if (Math.abs(path[k].at - at) < 14 && junctions.get(pointName(step.road, step.from)).length > 1) return false;
    if (!step.stop || k === path.length - 1) continue;
    const lineAt = path[k].at + (path[k + 1].at - path[k].at) * step.stop.share;
    if (Math.abs(lineAt - at) < 10) return false;
  }
  return true;
}

// How far along its route must a taxi be to stop comfortably?
function soonestStop(taxi) {
  return taxi.along + (taxi.speed * taxi.speed) / (2 * 3) + 5;
}

// Look for someone on the sidewalk ahead who'd like a ride.
function findFare(taxi) {
  const choices = [];
  for (const person of people) {
    if (person.taxi || person.isCustomer || person.crossing || person.scared > 0 || person.jumping > 0 || person.onStreet) continue;
    if (Math.hypot(person.x - taxi.x, person.y - taxi.y) > TAXI_LOOK_AHEAD) continue;
    const place = placeOnRoute(taxi, person); // emergency.js
    if (!place || place.side < 1.5 || place.side > 9) continue; // They must be on the driver's right.
    const at = taxi.along + place.ahead + 2; // so the back door stops beside them
    if (at < soonestStop(taxi) || !isGoodStop(taxi, at)) continue;
    if (isViewBlocked(person, pointOnPath(taxi.path, at), near.buildings)) continue; // hiding.js
    choices.push({ person, at });
  }
  return choices.length > 0 ? pickOne(choices) : null;
}

// traffic.js asks this how fast a driver may go. Anything that isn't a taxi just carries on.
function driveTaxi(taxi, speed, time) {
  if (!isTaxi(taxi)) return speed;
  if (taxi.rider) taxi.rideTime -= time;

  if (!taxi.curbStop) {
    taxi.nextFare -= time;
    if (taxi.nextFare > 0 || hearsSiren(taxi)) return speed;
    taxi.nextFare = 0.5; // Look again twice a second.
    if (!taxi.rider) {
      const fare = findFare(taxi);
      if (!fare) return speed;
      taxi.curbStop = { at: fare.at, person: fare.person, time: 0, arrived: false, waited: 0 };
      fare.person.taxi = taxi;
    } else {
      const at = soonestStop(taxi) + 5;
      if (taxi.rideTime > 0 || !isGoodStop(taxi, at)) return speed;
      taxi.curbStop = { at, person: null, time: 0, arrived: false, waited: 0 };
    }
  }

  const stop = taxi.curbStop;
  stop.time += time;
  const distance = stop.at - taxi.along;
  stop.arrived = distance < 0.5 && taxi.speed < 0.3;
  if (stop.arrived) stop.waited += time;
  if (taxi.rider && stop.waited > TAXI_CURB_TIME) {
    if (stop.person === null) letRiderOut(taxi, false);
    else taxi.rideTime = TAXI_RIDE_TIME * (1 + Math.random()); // They just got in, so off we go.
    finishStop(taxi);
  } else if (stop.time > TAXI_PATIENCE || (stop.person && !taxi.rider && stop.person.taxi !== taxi)) {
    finishStop(taxi); // They changed their mind, or something scared them away.
  }
  if (!taxi.curbStop) return speed;
  return Math.min(speed, distance < 0.3 ? 0 : Math.sqrt(2 * 3 * distance));
}

function finishStop(taxi) {
  taxi.curbStop = null;
  taxi.nextFare = 4 + Math.random() * 6;
}

// emergency.js asks this how far a vehicle should move over. Taxis pull in close to the curb before they stop.
function curbShift(vehicle) {
  if (!vehicle.curbStop || vehicle.curbStop.at - vehicle.along > 25) return 0;
  return Math.max(0, vehicle.road.w / 2 - 1.1 - laneOffset(vehicle.road, vehicle.lane));
}

// people.js calls this for everyone. The answer is true if they're busy with a taxi.
function meetTaxi(person, time) {
  if (person.isCustomer) return meetPlayer(person, time);
  const taxi = person.taxi;
  if (!taxi) return false;
  const isComing = traffic.includes(taxi) && taxi.curbStop && taxi.curbStop.person === person;
  if (!isComing || person.scared > 0) {
    person.taxi = null;
    return false;
  }
  if (!taxi.curbStop.arrived) waitFor(person, taxi);
  else if (walkToTaxi(person, taxi, time)) getInTaxi(person, taxi);
  return true;
}

// Stand still and watch it come.
function waitFor(person, vehicle) {
  person.speed = 0;
  person.angle = Math.atan2(vehicle.y - person.y, vehicle.x - person.x);
  person.onStreet = isOnStreet(person.x, person.y);
}

// ---------- Your taxi job ----------

// game.js calls this when the player presses T.
function toggleTaxiJob() {
  if (!isTaxi(player) || isGameOver() || splashTime > 0 || player.fuse > 0) return;
  playSwitch(); // sound.js
  if (taxiJob) endTaxiJob("Finished work");
  else taxiJob = { taxi: player, customer: null, stop: null, ways: null, wait: 0 };
}

// Stop working. Anyone riding with you gets out, and they aren't happy about it.
function endTaxiJob(text) {
  const { taxi, customer } = taxiJob;
  if (taxi.rider) {
    if (splashTime > 0) swimToShore(taxi);
    else if (taxi === player || allVehicles().includes(taxi)) letRiderOut(taxi, true);
    taxi.rider = null;
  }
  if (customer) customer.isCustomer = false;
  taxiJob = null;
  showNews(text);
}

// The taxi went in the water. Its rider climbs out where it left the road.
function swimToShore(taxi) {
  if (!canStand(safe.x, safe.y, allVehicles())) return;
  people.push(Object.assign(taxi.rider, { x: safe.x, y: safe.y, speed: 0, scared: 0, waiting: 1, isCustomer: false }));
}

function showNews(text) {
  taxiNews = { text, time: 4 };
}

// Could someone stand here? This works far away too, where the "near" lists don't reach.
function isOpenGround(x, y) {
  // Check all around them too, so nobody stands with a shoulder inside a wall.
  for (const [moveX, moveY] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8], [0.6, 0.6], [0.6, -0.6], [-0.6, 0.6], [-0.6, -0.6]]) {
    const isIn = (shape) => isInside(shape, x + moveX, y + moveY);
    if (!MAP.land.some(isIn) || MAP.water.some(isIn) || MAP.buildings.some(isIn)) return false;
  }
  if (METRO_STOPS.some((stop) => Math.hypot(stop.x - x, stop.y - y) < 10)) return false;
  return !MAP.roads.some(function (road) {
    const reach = road.w / 2 + ROAD_EDGE;
    if (!road.kmh || x < road.left - reach || x > road.right + reach || y < road.top - reach || y > road.bottom + reach) return false;
    return distanceToLine(road, x, y) < reach;
  });
}

// Is this place on a road too close to where it meets another one?
function isNearCorner(road, x, y) {
  for (let i = 0; i < road.p.length / 2; i++) {
    const isClose = Math.hypot(road.p[i * 2] - x, road.p[i * 2 + 1] - y) < 15;
    if (isClose && junctions.get(pointName(road, i)).length > 1) return true;
  }
  return false;
}

// Pick a random place beside a street, between "nearest" and "farthest" metres away.
// The answer is null if we can't find one that you can drive to.
function findTaxiStop(nearest, farthest) {
  const roads = MAP.roads.filter(function (road) {
    return road.kmh && road.kmh < 80 && road.name && road.right > player.x - farthest && road.left < player.x + farthest &&
      road.bottom > player.y - farthest && road.top < player.y + farthest;
  });
  for (let i = 0, routes = 0; i < 300 && routes < 6 && roads.length > 0; i++) {
    const road = pickOne(roads);
    const from = Math.floor(Math.random() * (road.p.length / 2 - 1));
    const step = makeStep(road, from, from + 1);
    const along = Math.random() * Math.hypot(step.endX - step.x, step.endY - step.y);
    const side = Math.random() < 0.5 ? 1 : -1;
    const roadX = step.x + step.dx * along;
    const roadY = step.y + step.dy * along;
    const distance = Math.hypot(roadX - player.x, roadY - player.y);
    if (!isOnMap(roadX, roadY, 15)) continue; // repairs.js
    if (distance < nearest || distance > farthest || isNearCorner(road, roadX, roadY)) continue;
    const curb = (road.w / 2 - 1.2) * side; // where you stop
    const sidewalk = (road.w / 2 + 1.7) * side; // where they stand
    const stop = {
      name: road.name,
      road,
      i: from,
      roadX,
      roadY,
      x: roadX - step.dy * curb,
      y: roadY + step.dx * curb,
      standX: roadX - step.dy * sidewalk,
      standY: roadY + step.dx * sidewalk,
    };
    if (!isOpenGround(stop.standX, stop.standY)) continue;
    // Is there a way to drive there? (see repairs.js)
    routes++;
    const ways = findWays([stop], farthest * 2.5);
    const guideThere = findGuide([stop], ways);
    if (guideThere.isRoute) return { stop, ways, far: guideThere.far };
  }
  return null;
}

// Someone has called for a taxi. They wait beside the street until you get there.
function findCustomer() {
  const found = findTaxiStop(PICKUP_NEAR, PICKUP_FAR);
  if (!found) return;
  const { standX, standY } = found.stop;
  const customer = makePedestrian(standX, standY, 0);
  customer.isCustomer = true;
  people.push(customer);
  Object.assign(taxiJob, { customer, stop: found.stop, ways: found.ways });
}

function forgetCustomer() {
  if (taxiJob.customer) taxiJob.customer.isCustomer = false;
  Object.assign(taxiJob, { customer: null, stop: null, ways: null, wait: 2 });
}

// people.js calls this for your customer. Stop close to them, and they get in.
function meetPlayer(person, time) {
  if (!taxiJob || taxiJob.customer !== person || person.scared > 0) return false;
  const isHere = Math.abs(player.speed) < 1 && Math.hypot(player.x - person.x, player.y - person.y) < TAXI_STOP_DISTANCE;
  if (!isHere || isChasing()) {
    waitFor(person, player);
    person.boardTime = 0;
    return true;
  }
  // If something blocks the way for too long, let them in anyway.
  person.boardTime = (person.boardTime || 0) + time;
  if (walkToTaxi(person, player, time) || person.boardTime > 8) startRide(person);
  return true;
}

// How fast do passengers expect you to go? Faster at night, and halfway between at dawn and dusk.
// This is only checked at the pickup, so your time limit never changes during a ride.
function taxiPace() {
  if (isNight()) return TAXI_NIGHT_PACE; // daynight.js
  if (crowdSize() < 1) return (TAXI_PACE + TAXI_NIGHT_PACE) / 2;
  return TAXI_PACE;
}

function startRide(person) {
  const found = findTaxiStop(DROP_NEAR, DROP_FAR);
  if (!found) {
    forgetCustomer(); // This is very rare. Someone else will call soon.
    return;
  }
  getInTaxi(person, player);
  playDoor();
  const timeLimit = found.far / taxiPace() + TAXI_EXTRA_TIME;
  const fare = Math.round(FARE_START + (found.far / 1000) * FARE_PER_KM);
  Object.assign(taxiJob, {
    customer: null,
    stop: found.stop,
    ways: found.ways,
    fare,
    timeLeft: timeLimit,
    hitsBefore: player.hits || 0,
    crashes: 0,
    starsBefore: wantedLevel,
    stars: 0,
    lateTime: 0,
  });
}

// The tip starts out as big as the fare. It only goes down if you crash, get in trouble with the police, or run late.
function tipNow() {
  const { fare, crashes, stars, lateTime } = taxiJob;
  const lost = crashes * CRASH_TIP_LOSS + stars * STAR_TIP_LOSS + lateTime / LATE_TIP_TIME;
  return Math.round(fare * Math.max(0, 1 - lost));
}

function finishRide() {
  const tip = tipNow();
  const { fare } = taxiJob;
  if (!letRiderOut(player, false)) return; // There's no room to open a door. Move a little!
  money += fare + tip;
  playDoor();
  playCash(); // sound.js
  showNews("You got $" + fare + (tip > 0 ? " + $" + tip + " tip!" : ", but no tip"));
  forgetCustomer();
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second.
function updateTaxis(time) {
  if (taxiNews) {
    taxiNews.time -= time;
    if (taxiNews.time <= 0) taxiNews = null;
  }
  if (taxiJob) updateTaxiJob(time);
  showTaxiBoxes();
}

function updateTaxiJob(time) {
  const lost = taxiJob.taxi.rider ? "Your passenger left without paying" : "Finished work";
  if (splashTime > 0 || player.fuse > 0 || isGameOver() || player !== taxiJob.taxi) {
    endTaxiJob(lost);
    return;
  }

  if (player.rider) {
    taxiJob.timeLeft = Math.max(0, taxiJob.timeLeft - time);
    if (taxiJob.timeLeft === 0) taxiJob.lateTime += time;
    // Count the crashes. Getting the taxi fixed doesn't make your passenger forget them.
    const hits = player.hits || 0;
    taxiJob.crashes += Math.max(0, hits - taxiJob.hitsBefore);
    taxiJob.hitsBefore = hits;
    taxiJob.stars += Math.max(0, wantedLevel - taxiJob.starsBefore);
    taxiJob.starsBefore = wantedLevel;
    const { stop } = taxiJob;
    if (Math.abs(player.speed) < 1 && Math.hypot(stop.x - player.x, stop.y - player.y) < TAXI_STOP_DISTANCE) finishRide();
    return;
  }

  const { customer } = taxiJob;
  if (customer) {
    if (people.includes(customer) && customer.scared <= 0) return;
    showNews("You lost your customer");
    forgetCustomer();
    return;
  }
  // Nobody gets into a taxi that's being chased by the police.
  taxiJob.wait -= time;
  if (taxiJob.wait > 0 || isChasing()) return;
  taxiJob.wait = 1;
  findCustomer();
}

// repairs.js asks this where the arrow should point. The answer is null if you have nowhere to go.
function taxiGoal() {
  return taxiJob && taxiJob.stop ? taxiJob : null;
}

function showTaxiBoxes() {
  moneyBox.textContent = "$" + money.toLocaleString("en-CA");
  let text = taxiNews ? taxiNews.text : "";
  if (taxiJob && !taxiNews) {
    const far = guide && taxiJob.stop && guide.shop === taxiJob.stop ? " · " + distanceText(guide.far) : "";
    if (player.rider) {
      const seconds = Math.ceil(taxiJob.timeLeft);
      const clock = seconds > 0 ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") : "Late!";
      const pay = "$" + taxiJob.fare + " + $" + tipNow() + " tip";
      text = "Drive to " + taxiJob.stop.name + far + " · " + clock + " · " + pay;
    } else if (isChasing()) text = "Lose the police before your next passenger";
    else if (taxiJob.customer) text = "Pick up your passenger on " + taxiJob.stop.name + far;
    else text = "Waiting for a call...";
  }
  taxiBox.textContent = text;
  taxiBox.hidden = text === "" || isGameOver();
}

// walking.js shows this in the hint box. The answer is "" if there's nothing to say.
function taxiHint() {
  if (!isTaxi(player) || taxiJob || Math.abs(player.speed) > 5) return "";
  return "Press T to pick up passengers for money";
}

// ---------- Drawing ----------

// traffic.js has already moved the pen, just like for the work vehicles in trucks.js.
function drawTaxi(l, w, color, taxi) {
  drawBlock(color, -l / 2, -w / 2, l, w);
  // Black and white checks along both sides.
  for (const y of [-w / 2 + 0.03, w / 2 - 0.31]) {
    for (let i = 0; i < 20; i++) {
      drawBlock(i % 2 === 0 ? "#1c1c1c" : "#ffffff", -l * 0.34 + i * 0.14, y, 0.14, 0.14);
      drawBlock(i % 2 === 0 ? "#ffffff" : "#1c1c1c", -l * 0.34 + i * 0.14, y + 0.14, 0.14, 0.14);
    }
  }
  drawBlock(WINDOW_COLOR, l * 0.12, -w * 0.34, l * 0.16, w * 0.68);
  drawBlock(WINDOW_COLOR, -l * 0.36, -w * 0.34, l * 0.1, w * 0.68);

  // The sign on the roof glows when the taxi is free.
  const isFree = !taxi.rider;
  pen.save();
  pen.translate(-l * 0.07, 0);
  if (isFree) {
    // Lots of faint circles on top of each other make a soft glow.
    for (let size = 0.5; size <= 1.6; size += 0.1) dot(pen, 0, 0, size, "rgba(255, 238, 130, 0.07)"); // trees.js
  }
  drawBlock("#1c1c1c", -0.36, -0.68, 0.72, 1.36);
  drawBlock(isFree ? LIT_COLOR : "#4a4a44", -0.3, -0.62, 0.6, 1.24);
  // The word is written big and then shrunk, because browsers don't like tiny letters.
  pen.rotate(Math.PI / 2);
  pen.scale(0.04, 0.04);
  pen.fillStyle = isFree ? "#1c1c1c" : "#85857c";
  pen.font = "bold 12px system-ui, sans-serif";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText("TAXI", 0, 1);
  pen.restore();
}

// walking.js calls this for anyone waiting for a taxi. They wave one arm in the air.
function drawWave(person) {
  const swing = Math.sin(lightClock * 9) * 0.35; // lights.js
  const angle = person.angle + 0.9 + swing;
  const x = person.x - Math.sin(person.angle) * 0.6;
  const y = person.y + Math.cos(person.angle) * 0.6;
  const handX = x + Math.cos(angle) * 1;
  const handY = y + Math.sin(angle) * 1;
  pen.strokeStyle = person.shirt;
  pen.lineWidth = 0.28;
  pen.lineCap = "round";
  pen.beginPath();
  pen.moveTo(x, y);
  pen.lineTo(handX, handY);
  pen.stroke();
  dot(pen, handX, handY, 0.2, "#e0b08c");
}

// A yellow circle beside the street shows you where to stop.
function drawTaxiStop() {
  if (!taxiJob || !taxiJob.stop || distanceOffScreen(taxiJob.stop.x, taxiJob.stop.y) > 10) return;
  const { x, y } = taxiJob.stop;
  pen.fillStyle = "rgba(247, 195, 27, 0.4)";
  pen.strokeStyle = "#f7c31b";
  pen.lineWidth = 0.35;
  pen.beginPath();
  pen.arc(x, y, 3.6 + Math.sin(lightClock * 4) * 0.3, 0, Math.PI * 2);
  pen.fill();
  pen.stroke();
}

// Your customer calls out to you. It's drawn on top of the trees, so you can always find them.
function drawTaxiCall() {
  if (!taxiJob || !taxiJob.customer) return;
  const { x, y } = taxiJob.customer;
  pen.font = "bold 1.8px system-ui, sans-serif";
  pen.textAlign = "center";
  pen.lineWidth = 0.5;
  pen.strokeStyle = "#1f2d28";
  pen.fillStyle = "#ffd23c";
  pen.strokeText("Taxi!", x, y - 2);
  pen.fillText("Taxi!", x, y - 2);
}
