// This file lets you plow through other vehicles when you drive a big work truck, a bus, or a stolen fire truck or SWAT truck.
// Whatever you hit gets pushed along, slides to one side and spins, instead of stopping you.
// Normal cars can't do that. They stop, but a fast crash still gives the other car a small shove.

// ---------- Settings: change these numbers and see what happens! ----------

const TRUCK_WEIGHT = 6;       // how many times heavier than a car a big truck is (bigger means you lose less speed)
const TRUCK_TOP_SPEED = 30.56; // the fastest big trucks, buses and stolen SWAT trucks can go (30.56 is about 110 km/h)
const TRUCK_BUMP = 0.33;      // how hard you can bump another big truck, compared with a car
const TRUCK_PUSH_SPEED = 0.3; // how fast you can keep pushing another big truck, in metres per second
const RAMS_PER_HIT = 4;       // your truck takes one hit of damage for every 4 cars it rams
const SIDE_KICK = 0.8;        // how much cars slide out to the side (0 pushes them straight ahead)
const MOST_KICK = 12;         // the fastest they can go sideways, in metres per second
const SLIDE_GRIP = 24;        // how quickly a sliding vehicle stops (smaller slides further, like on ice)
const MOST_SPIN = 3;          // the fastest a vehicle can spin after you hit it (0 means no spinning)
const SHOVE_SPEED = 11.1;     // a normal car that hits faster than this gives a bigger shove (11.1 is 40 km/h)
const SHOVE_TAP = 0.5;        // how far the other car slides if you hit it slower than that, in metres
const SHOVE_NEAR = 1;         // how far it slides if you hit it right at that speed
const SHOVE_FAR = 3;          // how far it slides if you hit it at top speed (make all three 0 for no small shoves)
const SHOVE_SPIN = 0.12;      // how much it turns if you hit it off-centre (0 means it doesn't)
const BACK_TO_LANE = 0.25;    // how quickly a driver steers back into their lane afterward (bigger is sharper)
const DRIVER_WAIT = 0.5;      // seconds after it stops sliding before its driver jumps out

let shoved = []; // vehicles that are sliding now, or whose driver hasn't jumped out yet

// Can this vehicle push others out of the way? "kind" means it's a work vehicle from trucks.js,
// and "isTruck" means it's one of the big ones, so vans and pickups can't.
// Fire trucks and SWAT trucks (see swat.js) can too, once you've stolen one.
function canRam(vehicle) {
  const isFireTruck = vehicle.type !== undefined && vehicle.type.name === "fire";
  return isFireTruck || isSwat(vehicle) || Boolean(vehicle.kind && vehicle.isTruck);
}

function weightOf(vehicle) {
  return vehicle.isTruck ? TRUCK_WEIGHT : 1;
}

// Was one of the vehicles we just pushed a big truck, right in front of us? Then it holds us back.
// The answer is undefined if there isn't one.
function findHeavy(pushed) {
  return pushed.find((vehicle) => vehicle.isTruck && vehicle.slide.straight > 0.5);
}

// ---------- Moving things apart ----------

// Two vehicles overlap. Which ways could "b" move to get clear of "a"? The shortest way comes first.
function waysOut(a, b) {
  const gapX = b.x - a.x;
  const gapY = b.y - a.y;
  const ways = [];
  for (const angle of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let reach = 0;
    for (const v of [a, b]) {
      const cos = Math.cos(v.angle);
      const sin = Math.sin(v.angle);
      reach += (Math.abs(cos * dx + sin * dy) * v.length + Math.abs(-sin * dx + cos * dy) * v.width) / 2;
    }
    const gap = gapX * dx + gapY * dy;
    const side = gap >= 0 ? 1 : -1; // move away from "a", not through it
    ways.push({ dx: dx * side, dy: dy * side, distance: reach - Math.abs(gap) + 0.02 });
  }
  return ways.sort((one, two) => one.distance - two.distance);
}

// Move a vehicle, unless that would put it in a building or the water. The answer is false if it can't go there.
function tryToMove(vehicle, x, y, angle) {
  const before = { x: vehicle.x, y: vehicle.y, angle: vehicle.angle };
  const crashesBefore = countCrashes(vehicle);
  Object.assign(vehicle, { x, y, angle });
  if (countCrashes(vehicle) > crashesBefore || isDeepWater(x, y)) {
    Object.assign(vehicle, before);
    return false;
  }
  // First responders also need their front wheels in the right place.
  if (vehicle.type) {
    vehicle.frontX = x + Math.cos(angle) * vehicle.length * 0.3;
    vehicle.frontY = y + Math.sin(angle) * vehicle.length * 0.3;
  }
  return true;
}

// ---------- Pushing ----------

// Vehicles in traffic follow a lane, like a train on a track. This takes them off it, so they can slide.
function takeOffRoute(vehicle) {
  if (traffic.includes(vehicle)) {
    traffic = traffic.filter((other) => other !== vehicle);
    vehicle.speed = 0;
    vehicle.braking = false;
    vehicle.driverInside = true; // they jump out once it stops
    parked.push(vehicle);
  } else if (responders.includes(vehicle) && !vehicle.trail) {
    // It was just driving by. Now it finds its own way back to the road and goes home.
    const { silent } = vehicle;
    joinChase(vehicle, [{ x: vehicle.x, y: vehicle.y }]);
    vehicle.silent = silent;
    vehicle.leaving = true;
    vehicle.age = LONGEST_TRIP;
  }
  vehicle.spot = null; // It isn't in its parking spot any more.
}

// Push "other" out of the way. (goX, goY) is the direction the pusher is moving.
// If it lands on another vehicle, that one gets pushed too. "pushed" lists everything pushed so far.
// The answer is false if it's stuck against something.
function shove(pusher, other, goX, goY, speed, pushed) {
  let way = null;
  for (const option of waysOut(pusher, other)) {
    if (way !== null || (option.distance > 1.5 && option.distance > speed * 0.06)) continue;
    const before = { x: other.x, y: other.y };
    if (!tryToMove(other, other.x + option.dx * option.distance, other.y + option.dy * option.distance, other.angle)) continue;
    // The police can't push each other into you, unless you're in a big truck.
    if (pusher !== player && !canRam(player) && vehiclesTouch(other, player)) Object.assign(other, before);
    else way = option;
  }
  if (way === null) return false;
  takeOffRoute(other);

  // Which side of the pusher is it on? If it's right in the middle, pick a side and stick with it.
  const across = -(other.x - pusher.x) * goY + (other.y - pusher.y) * goX;
  if (!shoved.includes(other)) {
    shoved.push(other);
    other.slide = { x: 0, y: 0, spin: 0, side: Math.random() < 0.5 ? -1 : 1, contact: 0, stopped: 0, straight: 0, isNew: true };
  }
  const slide = other.slide;
  slide.isSmall = false;
  if (Math.abs(across) > 0.3) slide.side = Math.sign(across);

  // A hit from straight behind pushes it forward a lot. A scrape along the side doesn't.
  const straight = Math.abs(way.dx * goX + way.dy * goY);
  // Big trucks hardly move, and a car sliding into one doesn't move it at all.
  const strength = !other.isTruck ? 1 : pusher.isTruck ? TRUCK_BUMP : 0;
  const forward = speed * strength * (0.3 + 0.7 * straight);
  const sideways = Math.min(MOST_KICK, speed * SIDE_KICK) * strength * slide.side;
  slide.isNew = slide.contact <= 0;
  slide.straight = straight;
  // A truck only gets one bump each time you hit it. Cars get carried along.
  if (!other.isTruck || slide.isNew) {
    slide.x = goX * forward - goY * sideways;
    slide.y = goY * forward + goX * sideways;
  }
  if (slide.isNew) slide.spin = (slide.side * strength * Math.min(MOST_SPIN, speed * 0.15)) / Math.sqrt(weightOf(other));
  slide.contact = 1;
  slide.stopped = 0;
  if (responders.includes(other)) {
    other.speed = 0;
    other.stunned = Math.max(other.stunned, 2);
  }

  pushed.push(other);
  pushIntoOthers(other, goX, goY, speed, pushed);
  return true;
}

// A vehicle has just been moved. Push anything it's touching now.
function pushIntoOthers(vehicle, goX, goY, speed, pushed) {
  if (pushed.length > 8) return; // that's enough dominoes
  for (const next of allVehicles()) {
    if (next === vehicle || pushed.includes(next) || !vehiclesTouch(vehicle, next)) continue;
    const gapX = next.x - vehicle.x;
    const gapY = next.y - vehicle.y;
    if (gapX * goX + gapY * goY < 0) continue; // It's behind us, so we're moving away from it.
    if (!shove(vehicle, next, goX, goY, speed * 0.7, pushed)) continue;
    if (next.slide.isNew) {
      playCrash(speed * 0.5);
      damageOther(next, speed * 0.7, vehicle);
    }
  }
}

// game.js calls this after moving the player's truck. It pushes everything the truck is touching.
// The answer is a vehicle that wouldn't move, or undefined if the way is clear.
function ramThrough(overlapping, time) {
  const direction = player.speed < 0 ? -1 : 1;
  const goX = Math.cos(player.angle) * direction;
  const goY = Math.sin(player.angle) * direction;
  let stuck;
  for (const other of allVehicles()) {
    if (!vehiclesTouch(player, other)) continue;
    const speed = player.speed;
    const pushed = [];
    const wasTraffic = traffic.includes(other);
    const wasResponder = responders.includes(other);
    if (!shove(player, other, goX, goY, Math.abs(speed), pushed)) {
      if (!overlapping.includes(other)) stuck = other;
      continue;
    }
    const heavy = findHeavy(pushed);
    if (!other.slide.isNew) {
      // We're still pushing it, which is hard work. With a big truck in the way, we can only creep.
      player.speed = moveToward(speed, 0, 1.5 * time);
      if (heavy) player.speed = Math.max(-TRUCK_PUSH_SPEED, Math.min(TRUCK_PUSH_SPEED, player.speed));
      continue;
    }

    // A new hit! It counts toward your stars, and damages them more than you.
    if (wasResponder) bumpResponder(other);
    if (wasTraffic) {
      ramVehicle(other);
      honk(other);
    }
    playCrash(Math.abs(speed));
    damageOther(other, speed, player);
    player.rams = (player.rams || 0) + 1;
    if (player.rams >= RAMS_PER_HIT || weightOf(other) > 1 || isInstantBlast(player, speed)) {
      player.rams = 0;
      damagePlayer(speed, other);
    }
    // Real physics: the heavier you are compared with them, the less speed you lose.
    player.speed = (speed * weightOf(player)) / (weightOf(player) + weightOf(other));
    if (heavy) player.speed = speed * 0.2; // like hitting a wall that gives way a little
  }
  return stuck;
}

// ---------- Small shoves from normal cars ----------

// game.js calls this when a normal car hits something. "from" is the player's car just before they touched.
function smallShove(other, from, speed) {
  if (other.isTruck) return; // Big trucks are too heavy.

  // Push it directly away from the side that was hit. Scraping along the side of a car hardly pushes it at all.
  const way = waysOut(from, other)[0];
  const straight = Math.abs(way.dx * Math.cos(from.angle) + way.dy * Math.sin(from.angle));
  const force = Math.abs(speed) * straight;
  if (force < HIT_SPEED) return; // This was only a touch (see damage.js).
  const isTap = force < SHOVE_SPEED;
  const howHard = Math.min(1, (force - SHOVE_SPEED) / (TOP_SPEED - SHOVE_SPEED));
  const distance = isTap ? SHOVE_TAP : SHOVE_NEAR + (SHOVE_FAR - SHOVE_NEAR) * howHard;
  if (distance === 0) return;
  const slideSpeed = Math.sqrt(2 * SLIDE_GRIP * distance); // the speed that takes this far to stop

  // Did you hit it off-centre? Then it turns too.
  const lever = (from.x - other.x) * way.dy - (from.y - other.y) * way.dx;
  const spin = Math.max(-1, Math.min(1, lever / (other.length / 2))) * slideSpeed * SHOVE_SPIN;

  // Cars in traffic stay in traffic, and drive back to their lane afterward (see returnToLane).
  if (!traffic.includes(other)) takeOffRoute(other);
  if (responders.includes(other) && !isTap) {
    other.speed = 0;
    other.stunned = Math.max(other.stunned, 1);
  }
  if (!shoved.includes(other)) shoved.push(other);
  other.slide = { x: way.dx * slideSpeed, y: way.dy * slideSpeed, spin, side: 1, contact: 0, stopped: 0, straight, isNew: true, isSmall: true };
}

// Remember how far a car in traffic has been knocked away from its lane. traffic.js adds this to its place on the road.
function knockFromLane(vehicle, before) {
  if (!vehicle.knock) vehicle.knock = { x: 0, y: 0, turn: 0 };
  vehicle.knock.x += vehicle.x - before.x;
  vehicle.knock.y += vehicle.y - before.y;
  vehicle.knock.turn += vehicle.angle - before.angle;
}

// traffic.js calls this while a vehicle drives. If it was knocked away from its lane, it steers back a little at a time.
function returnToLane(vehicle, time) {
  const knock = vehicle.knock;
  if (!knock) return;
  const size = Math.max(Math.hypot(knock.x, knock.y), Math.abs(knock.turn) * 2);
  const left = Math.max(0, size - vehicle.speed * BACK_TO_LANE * time);
  if (left === 0) {
    vehicle.angle -= knock.turn;
    vehicle.knock = null;
    return;
  }
  const turnBefore = knock.turn;
  knock.x *= left / size;
  knock.y *= left / size;
  knock.turn *= left / size;
  vehicle.angle += knock.turn - turnBefore;
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second. It keeps the vehicles you hit sliding until they stop.
function updateShoved(time) {
  const vehicles = allVehicles();
  shoved = shoved.filter(function (vehicle) {
    if (vehicles.includes(vehicle)) return true;
    vehicle.slide = null; // You drove off in it, or it's gone.
    return false;
  });

  for (const vehicle of shoved) {
    const slide = vehicle.slide;
    slide.contact = Math.max(0, slide.contact - time);
    const speed = Math.hypot(slide.x, slide.y);
    if (speed > 0.1) slideAlong(vehicle, speed, time);
    else slide.stopped += time;
  }

  for (const vehicle of shoved) {
    const isBurning = vehicle.fuse > 0 || vehicle.isWreck;
    if (vehicle.driverInside && (isBurning || vehicle.slide.stopped > DRIVER_WAIT)) letDriverOut(vehicle);
  }
  shoved = shoved.filter((vehicle) => vehicle.slide.stopped <= DRIVER_WAIT || vehicle.slide.contact > 0);
}

function slideAlong(vehicle, speed, time) {
  const slide = vehicle.slide;
  const before = { x: vehicle.x, y: vehicle.y, angle: vehicle.angle };
  // A small shove isn't strong enough to push a second vehicle, so it stops there.
  const inTheWay = slide.isSmall ? allVehicles().filter((other) => other !== vehicle && !vehiclesTouch(other, vehicle)) : [];
  const moved = tryToMove(vehicle, vehicle.x + slide.x * time, vehicle.y + slide.y * time, vehicle.angle + slide.spin * time);
  const isBlocked = inTheWay.some((other) => vehiclesTouch(other, vehicle));
  if (!moved || isBlocked || (splashTime <= 0 && vehiclesTouch(vehicle, player) && !canRam(player))) {
    // It slid into a building, the water's edge, another vehicle or you.
    Object.assign(vehicle, before);
    if (!moved) {
      playCrash(speed * loudnessAt(vehicle));
      damageOther(vehicle, speed, null);
    }
    slide.x = slide.y = slide.spin = 0;
    return;
  }
  for (const person of everyoneOnFoot()) {
    if (vehiclesTouch(person, vehicle)) pushAside(person, vehicle); // They jump out of the way.
  }
  if (traffic.includes(vehicle)) knockFromLane(vehicle, before);
  const pushed = [];
  if (!slide.isSmall) pushIntoOthers(vehicle, slide.x / speed, slide.y / speed, speed, pushed);
  if (!vehicle.isTruck && findHeavy(pushed)) slide.x = slide.y = 0; // It slid into a big truck.

  // The tires grip the road, so it slows down.
  const slower = Math.max(0, speed - SLIDE_GRIP * time) / speed;
  slide.x *= slower;
  slide.y *= slower;
  slide.spin *= slower;
}

function letDriverOut(vehicle) {
  vehicle.driverInside = false;
  leaveDriverBehind(vehicle); // people.js
}
