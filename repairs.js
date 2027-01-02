// This file runs the repair shops, and the arrow that guides you to the nearest one.
// The arrow also shows taxi drivers where to go (see taxis.js).

// ---------- Settings: change these numbers and see what happens! ----------

const FIX_TIME = 4;           // how many seconds a repair takes
const REPAIR_PRICE = 5;       // how many dollars it costs to fix each point of damage (0 is free)
const FIX_DISTANCE = 6;       // how close to the middle of the repair spot you must park, in metres
const ARROW_LOOK_AHEAD = 40;  // the arrow points this far along the road, in metres

// Each of these must match the name of a building in map.js.
const REPAIR_SHOPS = [
  "Auto Chuck",
  "Auto Bonz Repair",
  "Champion Chap Auto",
  "Bird Autobody & Glass",
  "Middle Isle Collision",
  "Exactly Right Mechanical",
  "Major AutoGo",
  "Bernie's Repair",
  "Bow & Arrow Auto Repair",
  "Alpine Auto Repairs",
  "Fresh Auto Electric",
  "C&C Car Repair",
  "Brians With an I Mechanical",
  "Top End Automotive",
  "Spartan Collision",
  "Continental Car Care",
  "Handyman Collision",
  "Rubber Boot Garage",
];

let shops = [];               // game.js fills this list by calling setUpShops
let fixingTime = 0;           // how long the current repair has been going
let guide = null;             // where the arrow is pointing, or null if there's no arrow
let nextGuideIn = 0;

// ---------- Finding the way ----------

// Is there space for a car here? We check a circle of points around it.
function hasRoomToPark(x, y) {
  const buildings = MAP.buildings.filter((b) => Math.hypot(b.p[0] - x, b.p[1] - y) < 200);
  for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 6) {
    const edgeX = x + Math.cos(angle) * 2.8;
    const edgeY = y + Math.sin(angle) * 2.8;
    if (edgeX > MAP.bounds.maxX || edgeX < MAP.bounds.minX || edgeY > MAP.bounds.maxY || edgeY < MAP.bounds.minY) return false;
    if (buildings.some((b) => isInside(b, edgeX, edgeY))) return false;
  }
  return true;
}

// Each shop has a repair spot, just off the closest street.
function makeShop(name) {
  const building = MAP.buildings.find((place) => place.name === name);
  if (!building) return null;
  let best = null;
  for (const road of MAP.roads) {
    if (!road.kmh) continue;
    if (Math.hypot(road.p[0] - building.p[0], road.p[1] - building.p[1]) > 1500) continue; // too far to matter
    for (let i = 0; i < road.p.length / 2 - 1; i++) {
      const step = makeStep(road, i, i + 1);
      const length = Math.hypot(step.endX - step.x, step.endY - step.y);
      for (let j = 0; j < building.p.length; j += 2) {
        const gapX = building.p[j] - step.x;
        const gapY = building.p[j + 1] - step.y;
        const along = Math.max(0, Math.min(length, gapX * step.dx + gapY * step.dy));
        const x = step.x + step.dx * along;
        const y = step.y + step.dy * along;
        const distance = Math.hypot(building.p[j] - x, building.p[j + 1] - y);
        if (!best || distance < best.distance) {
          best = { road, i, x, y, distance, towardX: building.p[j] - x, towardY: building.p[j + 1] - y };
        }
      }
    }
  }
  // Move off the street toward the building, but leave room to park.
  let move = Math.max(0, Math.min(best.distance - 3.5, best.road.w / 2 + 3)) / best.distance;
  while (move > 0 && !hasRoomToPark(best.x + best.towardX * move, best.y + best.towardY * move)) move -= 0.05;
  move = Math.max(0, move);
  return {
    name,
    road: best.road,
    i: best.i,
    roadX: best.x,
    roadY: best.y,
    x: best.x + best.towardX * move,
    y: best.y + best.towardY * move,
  };
}

// Is this place on the map, and at least "gap" metres from the edge? Some streets run past it.
function isOnMap(x, y, gap) {
  const { minX, maxX, minY, maxY } = MAP.bounds;
  return x > minX + gap && x < maxX - gap && y > minY + gap && y < maxY - gap;
}

let waysToShops;              // game.js fills this in by calling setUpShops

// For every point on every street: how far is the nearest of these places by road, and which point comes next?
// We start at the places and spread out along the streets, one point at a time, up to "farthest" metres.
// "links" says which roads connect. It's the public streets, unless you pass something else (see fires.js).
function findWays(places, farthest = Infinity, links = junctions) {
  const ways = new Map();
  const toVisit = [];
  function look(road, i, next, shop) {
    const x = road.p[i * 2];
    const y = road.p[i * 2 + 1];
    if (!isOnMap(x, y, 3)) return; // You can't drive there.
    const name = pointName(road, i);
    const far = next.far + Math.hypot(x - next.x, y - next.y);
    const known = ways.get(name);
    if (far > farthest || (known && known.far <= far)) return; // It's too far, or we already know a shorter way.
    ways.set(name, { x, y, far, next, shop });
    toVisit.push(name);
  }
  for (const shop of places) {
    const end = { x: shop.roadX, y: shop.roadY, far: 0, next: null };
    look(shop.road, shop.i, end, shop);
    if (!shop.road.one) look(shop.road, shop.i + 1, end, shop);
  }
  for (let v = 0; v < toVisit.length; v++) {
    const place = ways.get(toVisit[v]);
    for (const { road, i } of links.get(toVisit[v])) {
      if (i > 0) look(road, i - 1, place, place.shop);
      if (i < road.p.length / 2 - 1 && !road.one) look(road, i + 1, place, place.shop); // Never the wrong way!
    }
  }
  return ways;
}

// game.js calls this once, when the map is ready.
function setUpShops() {
  shops = REPAIR_SHOPS.map(makeShop).filter((shop) => shop !== null);
  waysToShops = findWays(shops);
}

// Every piece of street within 30 metres, or just the nearest one if there aren't any that close.
function findStreetsNear(place) {
  const streets = [];
  for (const road of near.roads) {
    if (!road.kmh) continue;
    if (road.left > place.x + 30 || road.right < place.x - 30 || road.top > place.y + 30 || road.bottom < place.y - 30) continue;
    for (let i = 0; i < road.p.length / 2 - 1; i++) {
      const step = makeStep(road, i, i + 1);
      const length = Math.hypot(step.endX - step.x, step.endY - step.y);
      const along = Math.max(0, Math.min(length, (place.x - step.x) * step.dx + (place.y - step.y) * step.dy));
      const x = step.x + step.dx * along;
      const y = step.y + step.dy * along;
      const distance = Math.hypot(place.x - x, place.y - y);
      if (distance < 30) streets.push({ road, i, x, y, distance });
    }
  }
  if (streets.length > 0) return streets;
  const nearest = findNearestRoad(place, 200);
  return nearest ? [nearest] : [];
}

// Work out which of these places to go to, and which way to point the arrow. "ways" comes from findWays.
function findGuide(places, ways) {
  // Close to one? Then point straight at it.
  let closest = places[0];
  for (const shop of places) {
    if (Math.hypot(shop.x - player.x, shop.y - player.y) < Math.hypot(closest.x - player.x, closest.y - player.y)) closest = shop;
  }
  const straight = Math.hypot(closest.x - player.x, closest.y - player.y);
  const direct = { shop: closest, far: straight, x: closest.x, y: closest.y, route: [closest] };
  if (straight < 45) return direct;

  // Otherwise, follow the streets. Try both ends of the street we're on.
  // Several streets can be close together, such as the two sides of a divided road,
  // so try them all and pick the shortest way.
  let best = null;
  for (const street of findStreetsNear(player)) {
    if (street.road === closest.road && street.i === closest.i) return direct;
    for (const i of street.road.one ? [street.i + 1] : [street.i, street.i + 1]) {
      const place = ways.get(pointName(street.road, i));
      if (!place) continue;
      const far = place.far + Math.hypot(place.x - street.x, place.y - street.y);
      const score = far + street.distance * 3; // It's better to stay on the street we're on.
      if (!best || score < best.score) best = { score, far, place, street };
    }
  }
  if (!best) return direct;

  const route = [best.street];
  for (let place = best.place; place; place = place.next) route.push(place);
  const shop = best.place.shop;
  route.push(shop);

  // Go a little way along the route, and point the arrow there.
  let left = ARROW_LOOK_AHEAD;
  let i = 0;
  while (i < route.length - 2) {
    const length = Math.hypot(route[i + 1].x - route[i].x, route[i + 1].y - route[i].y);
    if (length >= left) break;
    left -= length;
    i++;
  }
  const length = Math.hypot(route[i + 1].x - route[i].x, route[i + 1].y - route[i].y) || 1;
  const share = Math.min(1, left / length);
  return {
    shop,
    isRoute: true, // we found a way along the streets
    far: best.far,
    x: route[i].x + (route[i + 1].x - route[i].x) * share,
    y: route[i].y + (route[i + 1].y - route[i].y) * share,
    route,
  };
}

// ---------- Paying ----------

// How many points of damage can you pay to fix? If you can't afford them all, the shop fixes some of them.
function pointsToFix() {
  const hits = player.hits || 0;
  return REPAIR_PRICE > 0 ? Math.min(hits, Math.floor(money / REPAIR_PRICE)) : hits;
}

// The repair is finished, so pay for it.
function payForRepair() {
  const points = pointsToFix();
  const hitsLeft = player.hits - points;
  const dentsLeft = player.dents.slice(0, hitsLeft);
  repairVehicle(player); // damage.js
  player.hits = hitsLeft;
  player.dents = dentsLeft;
  money -= points * REPAIR_PRICE; // taxis.js
  const bill = "You paid $" + points * REPAIR_PRICE;
  showNews(hitsLeft > 0 ? bill + ", but couldn't afford to fix everything" : bill + " for repairs");
}

// ---------- Every moment ----------

// Which shop is the player parked at? The answer is null if there isn't one.
function shopHere() {
  if (player.onFoot) return null;
  return shops.find((shop) => Math.hypot(shop.x - player.x, shop.y - player.y) < FIX_DISTANCE) || null;
}

// game.js calls this about 60 times a second.
function updateRepairs(time) {
  const canDrive = !player.onFoot && !player.isWreck && !isGameOver() && splashTime <= 0;
  const hits = player.hits || 0;

  // The arrow appears when the vehicle starts to smoke, or when you have a taxi job.
  nextGuideIn -= time;
  const job = taxiGoal(); // taxis.js
  if (!canDrive || (!job && (hits < SMOKE_HITS || pointsToFix() === 0)) || player.fuse > 0) {
    guide = null;
    nextGuideIn = 0;
  } else if (nextGuideIn <= 0) {
    guide = job ? findGuide([job.stop], job.ways) : findGuide(shops, waysToShops);
    nextGuideIn = 0.2;
  }

  // Park on the repair spot to get fixed. Driving off stops the repair.
  const isFixing = canDrive && pointsToFix() > 0 && !(player.fuse > 0) && Math.abs(player.speed) < 0.5 && shopHere() !== null;
  if (!isFixing) {
    fixingTime = 0;
    return;
  }
  const before = fixingTime;
  fixingTime += time;
  // Every half second there's a new sound: an air wrench, then a hammer, and so on.
  const sound = Math.floor(fixingTime / 0.5);
  if (before === 0 || sound > Math.floor(before / 0.5)) playFixing(sound);
  if (fixingTime >= FIX_TIME) {
    payForRepair();
    guide = null;
    fixingTime = 0;
    playAllDone();
  }
}

// Is the player on foot, close to something that's about to explode?
function isInDanger() {
  return player.onFoot && parked.some(function (vehicle) {
    return vehicle.fuse > 0 && Math.hypot(vehicle.x - player.x, vehicle.y - player.y) < BLAST_DISTANCE * blastSize(vehicle) + 5;
  });
}

// walking.js shows this in the hint box. The answer is "" if there's nothing to say.
function damageHint() {
  if (player.fuse > 0) return "It's going to blow! Stop, press E and RUN! " + Math.ceil(player.fuse);
  if (isInDanger()) return "It's going to blow! RUN!";
  if (fixingTime > 0) return "Fixing... " + Math.min(99, Math.floor((fixingTime / FIX_TIME) * 100)) + "%";
  const price = pointsToFix() * REPAIR_PRICE;
  if (!player.onFoot && player.hits > 0 && shopHere()) {
    if (pointsToFix() === 0) return "You need $" + REPAIR_PRICE + " to get anything fixed here";
    return (pointsToFix() < player.hits ? "Stop here to fix some of the damage ($" : "Stop here to get fixed ($") + price + ")";
  }
  if (!player.onFoot && player.hits >= SMOKE_HITS && pointsToFix() === 0) {
    return "You can't afford repairs! " + (isTaxi(player) ? "Finish a ride to earn some money" : "Find a taxi to earn some money");
  }
  if (taxiGoal() && player.hits >= SMOKE_HITS) return "Your taxi needs fixing! Press T to stop work and find a repair shop";
  if (guide && !taxiGoal()) {
    return (player.hits >= FIRE_HITS ? "One more hit and it blows! " : "") + "Follow the arrow to " + guide.shop.name + " (" + distanceText(guide.far) + ", $" + price + ")";
  }
  return "";
}

function distanceText(metres) {
  return metres < 1000 ? Math.round(metres / 10) * 10 + " m" : (metres / 1000).toFixed(1) + " km";
}

// The arrow hides once you reach the shop. Taxi drivers don't care about shops, so theirs stays.
function isGuideShown() {
  return guide !== null && (taxiGoal() !== null || shopHere() === null);
}

// ---------- Drawing ----------

// A blue circle on the ground marks each repair spot.
function drawRepairSpots() {
  for (const shop of shops) {
    if (distanceOffScreen(shop.x, shop.y) > 10) continue;
    pen.fillStyle = "rgba(35, 110, 190, 0.45)";
    pen.strokeStyle = "white";
    pen.lineWidth = 0.3;
    pen.beginPath();
    pen.arc(shop.x, shop.y, 3.6, 0, Math.PI * 2);
    pen.fill();
    pen.stroke();
    pen.fillStyle = "white";
    pen.font = "bold 2.4px system-ui, sans-serif";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText("FIX", shop.x, shop.y);
    pen.textBaseline = "alphabetic";
  }
}

// A big arrow beside the vehicle. It's drawn in pixels, so it stays the same size at every zoom.
function drawGuide() {
  if (!isGuideShown()) return;
  const angle = Math.atan2(guide.y - player.y, guide.x - player.x);
  pen.save();
  pen.setTransform(1, 0, 0, 1, canvas.width / 2, canvas.height / 2);
  pen.rotate(angle);
  pen.translate(95, 0);
  pen.beginPath();
  for (const [x, y] of [[34, 0], [6, -24], [6, -10], [-24, -10], [-24, 10], [6, 10], [6, 24]]) pen.lineTo(x, y);
  pen.closePath();
  pen.fillStyle = "#ffd23c";
  pen.strokeStyle = "#1f2d28";
  pen.lineWidth = 5;
  pen.lineJoin = "round";
  pen.stroke();
  pen.fill();
  pen.restore();
}

// Show the way and the shop on the mini-map. If the shop is too far away, its mark waits at the edge.
function drawGuideOnMiniMap() {
  if (!isGuideShown()) return;
  const scale = MINI_SIZE / MINI_RANGE;
  const middle = MINI_SIZE / 2;
  miniPen.strokeStyle = "#2f7fe0";
  miniPen.lineWidth = 4;
  miniPen.lineJoin = "round";
  miniPen.beginPath();
  miniPen.moveTo(middle, middle);
  for (const place of guide.route) {
    miniPen.lineTo(middle + (place.x - player.x) * scale, middle + (place.y - player.y) * scale);
  }
  miniPen.stroke();
  const edge = middle - 10;
  miniPen.fillStyle = "#2f7fe0";
  miniPen.strokeStyle = "white";
  miniPen.lineWidth = 2;
  miniPen.beginPath();
  miniPen.arc(
    middle + Math.max(-edge, Math.min(edge, (guide.shop.x - player.x) * scale)),
    middle + Math.max(-edge, Math.min(edge, (guide.shop.y - player.y) * scale)),
    7, 0, Math.PI * 2);
  miniPen.fill();
  miniPen.stroke();
}
