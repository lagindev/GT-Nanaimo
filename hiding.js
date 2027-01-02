// This file lets you hide from the police. During a chase they only know where you are while
// someone can see you. Get out of sight and they search the last place they saw you.
// Stay hidden for long enough and the chase is over!

// ---------- Settings: change these numbers and see what happens! ----------

const HIDE_TIME = 15;         // how many seconds you must stay hidden to escape
const SIGHT_DISTANCE = 60;    // how far the police can see, in metres (buildings block their view)
const LOSE_TIME = 1;          // seconds out of sight before they've really lost you
const HELI_SIGHT = 70;        // how far the helicopter can see (it looks over buildings, but not through trees)
const SWAP_SIGHT = 10;        // in a car they don't know, they only recognize you from this close...
const SWAP_TIME = 1;          // ...and it takes them this many seconds
const LOT_SIGHT = 10;         // the same distance, when you're stopped beside parked cars in a parking lot
const TREE_SIGHT = 6;         // the same, when you're on foot under a tree or in a bush
const COVER_START = 25;       // if they're watching when you reach a lot or tree, they must be farther away than this
const SEARCH_REACH = 90;      // how far they search from the last place they saw you, in metres
const SEARCH_SPEED = 15;      // how fast police cars go while searching, in metres per second
const LOOK_EVERY = 0.15;      // seconds between checks for who can see you

const hideBox = document.getElementById("hide");
const hideText = document.getElementById("hide-text");
const hideBar = document.getElementById("hide-bar");

let lastSeen = null;          // where the police last saw you
let hasBeenSeen = false;      // you can't hide from the police until they've arrived
let unseenTime = 0;           // how long nobody has been able to see you
let recognizeTime = 0;        // how long they've been looking at a car they don't know
let nextLookIn = 0;
let knownCars = new Set();    // vehicles the police have seen you in

// Have the police lost you?
function isHidden() {
  return isChasing() && unseenTime > LOSE_TIME;
}

// Where do the police think you are?
function knownPlace() {
  return isHidden() ? lastSeen : player;
}

// Someone saw you, or you did something that gave you away.
function spotPlayer() {
  unseenTime = 0;
  recognizeTime = 0;
  if (!player.onFoot) knownCars.add(player);
}

// chase.js calls this when a chase ends.
function stopHiding() {
  lastSeen = null;
  hasBeenSeen = false;
  unseenTime = 0;
  recognizeTime = 0;
  knownCars = new Set();
}

// ---------- Hiding places ----------

// Are you in a vehicle that the police haven't seen you in?
function isInUnknownCar() {
  return !player.onFoot && !knownCars.has(player);
}

// Have you stopped in a parking lot, with a parked car close beside you?
function isInLot() {
  if (player.onFoot || Math.abs(player.speed) > 1 || !isInsideAny(near.parking, player.x, player.y)) return false;
  return parked.some((car) => car.spot && !car.isWreck && Math.hypot(car.x - player.x, car.y - player.y) < 7);
}

// Which tree or bush is covering you? Running gives you away.
function findCover() {
  if (!player.onFoot || isSwimming() || player.speed > WALK_SPEED + 0.1) return undefined;
  return nearPlants.find(function (plant) {
    return Math.hypot(plant.x - player.x, plant.y - player.y) < plant.size + (plant.isTree ? 0 : 0.5);
  });
}

// ---------- Who can see you? ----------

// Is there a building between these two places?
function isViewBlocked(from, to, buildings) {
  const gapX = to.x - from.x;
  const gapY = to.y - from.y;
  const distance = Math.hypot(gapX, gapY);
  for (let d = 2; d < distance; d += 2) {
    if (isInsideAny(buildings, from.x + (gapX / distance) * d, from.y + (gapY / distance) * d)) return true;
  }
  return false;
}

function canPoliceSeeYou() {
  const cover = findCover();
  let reach = SIGHT_DISTANCE;
  if (isInUnknownCar()) reach = SWAP_SIGHT;
  else if (cover || isInLot()) reach = !isHidden() ? COVER_START : cover ? TREE_SIGHT : LOT_SIGHT;

  if (helicopter && !helicopter.leaving && !(cover && cover.isTree)) {
    const heliReach = isInUnknownCar() ? SWAP_SIGHT : HELI_SIGHT;
    if (Math.hypot(helicopter.x - player.x, helicopter.y - player.y) < heliReach) return true;
  }

  const lookers = responders.filter((police) => isChaser(police) && !police.empty).concat(officers).filter(function (looker) {
    return Math.hypot(looker.x - player.x, looker.y - player.y) < reach;
  });
  if (lookers.length === 0) return false;
  const buildings = near.buildings.filter(function (b) {
    return b.right > player.x - reach && b.left < player.x + reach && b.bottom > player.y - reach && b.top < player.y + reach;
  });
  return lookers.some((looker) => !isViewBlocked(looker, player, buildings));
}

// ---------- Every moment ----------

// chase.js calls this about 60 times a second during a chase.
function updateHiding(time) {
  if (splashTime > 0) return;
  unseenTime = hasBeenSeen ? unseenTime + time : 0;
  nextLookIn -= time;
  if (nextLookIn <= 0) {
    nextLookIn = LOOK_EVERY;
    if (canPoliceSeeYou()) {
      hasBeenSeen = true;
      // It takes them a moment to be sure about a car they don't know.
      recognizeTime += LOOK_EVERY;
      if (!isInUnknownCar() || recognizeTime >= SWAP_TIME) spotPlayer();
    } else {
      recognizeTime = 0;
    }
  }

  if (!isHidden()) {
    // Remember this, in case they lose you.
    lastSeen = { x: player.x, y: player.y, angle: player.angle, speed: player.speed, onFoot: player.onFoot };
  } else if (unseenTime > LOSE_TIME + HIDE_TIME) {
    escapeChase(); // chase.js
    say(LOST_THEM); // metro.js
  }
}

// ---------- Searching ----------

// Where should this police car or officer look? First they go to the last place they saw you,
// then they check one place after another around it.
function chooseSearchTarget(searcher, buildings, time) {
  if (!searcher.isSearching) {
    searcher.isSearching = true;
    searcher.isLooking = false; // true once they've reached the last place they saw you
    searcher.searchTime = 8;
    // A police car on a shortcut isn't following your trail, so it needs a new route.
    if (searcher.shortcutTime > 0) searcher.trail = findRoute(searcher, lastSeen, false) || [{ x: lastSeen.x, y: lastSeen.y }];
    searcher.shortcutTime = 0;
  }
  searcher.searchTime -= time;
  trimTrail(searcher, buildings);
  const end = searcher.trail[searcher.trail.length - 1];
  const hasArrived = Math.hypot(end.x - searcher.x, end.y - searcher.y) < (searcher.onFoot ? 2 : 10);
  if (hasArrived || searcher.searchTime <= 0) {
    searcher.isLooking = true;
    searcher.searchTime = 4 + Math.random() * 4;
    searcher.trail = searcher.onFoot ? pickPlaceOnFoot(searcher) : pickPlaceToDrive(searcher);
  }
  return aimAlongTrail(searcher);
}

// A random place nearby. They guess that you kept going the same way.
function guessPlace(reach) {
  const ahead = Math.min(reach / 2, Math.max(0, lastSeen.speed) * 3);
  const angle = Math.random() * Math.PI * 2;
  const distance = Math.sqrt(Math.random()) * reach;
  return {
    x: lastSeen.x + Math.cos(lastSeen.angle) * ahead + Math.cos(angle) * distance,
    y: lastSeen.y + Math.sin(lastSeen.angle) * ahead + Math.sin(angle) * distance,
  };
}

function pickPlaceToDrive(police) {
  for (let i = 0; i < 3; i++) {
    const route = findRoute(police, guessPlace(SEARCH_REACH), false);
    if (route) return route;
  }
  // It isn't close to a road, so head for the nearest one.
  const road = findNearestRoad(police, 80);
  return [road ? { x: road.x, y: road.y } : { x: lastSeen.x, y: lastSeen.y }];
}

function pickPlaceOnFoot(officer) {
  for (let i = 0; i < 8; i++) {
    const place = guessPlace(SEARCH_REACH / 3);
    if (canStand(place.x, place.y, []) && isClearTo(officer, place, near.buildings)) return [place];
  }
  return [{ x: officer.x, y: officer.y }];
}

// They've spotted you again, so go back to chasing.
function stopSearching(searcher) {
  searcher.isSearching = false;
  searcher.isLooking = false;
  const route = searcher.onFoot ? null : findRoute(searcher, player, false);
  searcher.trail = route || [{ x: player.x, y: player.y }];
}

// ---------- The countdown on the screen ----------

function showHiding() {
  hideBox.hidden = !isHidden() || isGameOver();
  if (hideBox.hidden) return;
  const left = Math.max(0, LOSE_TIME + HIDE_TIME - unseenTime);
  const cover = findCover();
  let how = "Out of sight";
  if (cover) how = cover.isTree ? "Under a tree" : "In the bushes";
  else if (isInLot()) how = "Parked out of sight";
  else if (isInUnknownCar()) how = "They don't know this car";
  hideText.textContent = how + " · Stay hidden: " + Math.ceil(left);
  hideBar.style.width = (left / HIDE_TIME) * 100 + "%";
}
