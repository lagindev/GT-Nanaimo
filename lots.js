// This file fills the parking lots with empty cars. Walk up to one and press E to take it!
// The map only knows the shape of each parking lot, so we work out where the cars go ourselves.

// ---------- Settings: change these numbers and see what happens! ----------

const LOT_FULLNESS = 0.4;     // 0.4 means 40 out of every 100 parking spots have a car (0 is none)
const LOT_TRUCK_SHARE = 0.15; // how many of the parked vehicles are vans and pickups (see trucks.js)
const SPOT_WIDTH = 3;         // metres from one parked car to the next
const SPOT_LENGTH = 5;        // how long a parking spot is, in metres
const LANE_WIDTH = 7;         // room to drive between the rows, in lots where the map shows no lanes
const LOT_CHECK_TIME = 0.2;   // seconds between checks for spots coming into view

let fillLots = true;          // At the start, parked cars may appear on the screen too.
let nextLotCheckIn = 0;

// ---------- Working out where the parking spots are ----------

// Do these two shapes come anywhere near each other?
function boxesTouch(a, b, gap) {
  return a.right > b.left - gap && a.left < b.right + gap && a.bottom > b.top - gap && a.top < b.bottom + gap;
}

// Find every spot in a parking lot. We only do this once for each lot, when you first come near it.
function findSpots(lot) {
  const roads = MAP.roads.filter((road) => boxesTouch(road, lot, road.w));
  const buildings = MAP.buildings.filter((building) => boxesTouch(building, lot, 0));
  lot.spots = [];

  // Is this point on the lot, and clear of roads, buildings and the edge of the map?
  function isFree(x, y) {
    if (!isInside(lot, x, y) || isInsideAny(buildings, x, y)) return false;
    if (x < MAP.bounds.minX || x > MAP.bounds.maxX || y < MAP.bounds.minY || y > MAP.bounds.maxY) return false;
    return !roads.some(function (road) {
      const reach = road.w / 2 + (road.kmh ? 1 : 0);
      if (x < road.left - reach || x > road.right + reach || y < road.top - reach || y > road.bottom + reach) return false;
      return distanceToLine(road, x, y) < reach;
    });
  }

  function tryToAddSpot(x, y, angle) {
    if (!isFree(x, y)) return;
    const spot = { x: x, y: y, angle: angle, length: SPOT_LENGTH, width: SPOT_WIDTH - 0.2, used: false };
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // The middle is free, so check the corners and the sides too.
    for (const ahead of [-SPOT_LENGTH / 2, 0, SPOT_LENGTH / 2]) {
      for (const across of [-1.2, 0, 1.2]) {
        if (!isFree(x + cos * ahead - sin * across, y + sin * ahead + cos * across)) return;
      }
    }
    if (shops.some((shop) => Math.hypot(shop.x - x, shop.y - y) < FIX_DISTANCE + 4)) return; // Keep repair spots free.
    if (lot.spots.some((other) => vehiclesTouch(other, spot))) return;
    lot.spots.push(spot);
  }

  // Cars park on both sides of each driving lane, facing it or backed in.
  for (const road of roads) {
    if (road.kmh) continue; // Nobody parks like this on a real street.
    for (let i = 0; i < road.p.length / 2 - 1; i++) {
      const step = makeStep(road, i, i + 1);
      const length = Math.hypot(step.endX - step.x, step.endY - step.y);
      for (let along = SPOT_WIDTH / 2; along < length; along += SPOT_WIDTH) {
        for (const side of [1, -1]) {
          const across = (road.w / 2 + SPOT_LENGTH / 2 + 0.3) * side;
          const x = step.x + step.dx * along - step.dy * across;
          const y = step.y + step.dy * along + step.dx * across;
          tryToAddSpot(x, y, Math.atan2(step.dx * side, -step.dy * side));
        }
      }
    }
  }
  if (lot.spots.length === 0) addRows(lot, tryToAddSpot);
}

// The map shows no lanes in this lot, so make rows that line up with its longest side.
function addRows(lot, tryToAddSpot) {
  let longest = 0;
  let side = null;
  for (let i = 0; i < lot.p.length; i += 2) {
    const next = (i + 2) % lot.p.length;
    const gapX = lot.p[next] - lot.p[i];
    const gapY = lot.p[next + 1] - lot.p[i + 1];
    const length = Math.hypot(gapX, gapY);
    if (length <= longest) continue;
    longest = length;
    side = { x: lot.p[i], y: lot.p[i + 1], dx: gapX / length, dy: gapY / length };
  }
  if (side === null) return;

  // Which way is the inside of the lot?
  const middleX = side.x + (side.dx * longest) / 2;
  const middleY = side.y + (side.dy * longest) / 2;
  const inward = isInside(lot, middleX - side.dy, middleY + side.dx) ? 1 : -1;
  const size = Math.hypot(lot.right - lot.left, lot.bottom - lot.top);

  // A row of cars, a lane to drive in, a row of cars, then the same again.
  for (let start = 0.3; start < size; start += SPOT_LENGTH * 2 + LANE_WIDTH + 0.3) {
    for (const row of [start, start + SPOT_LENGTH + LANE_WIDTH]) {
      const across = (row + SPOT_LENGTH / 2) * inward;
      for (let along = -size; along < size; along += SPOT_WIDTH) {
        const x = side.x + side.dx * along - side.dy * across;
        const y = side.y + side.dy * along + side.dx * across;
        tryToAddSpot(x, y, Math.atan2(side.dx, -side.dy));
      }
    }
  }
}

// ---------- Parking the cars ----------

function makeParkedCar(spot) {
  const isBackedIn = Math.random() < 0.25;
  const car = {
    x: spot.x,
    y: spot.y,
    angle: spot.angle + (isBackedIn ? Math.PI : 0) + (Math.random() - 0.5) * 0.06, // Nobody parks perfectly.
    speed: 0,
    length: 4.6,
    width: 1.9,
    color: pickOne(TRAFFIC_COLORS),
    isTruck: false,
    hits: 0,
    dents: [],
    spot: spot, // walking.js removes this when you drive it away
  };
  if (Math.random() < LOT_TRUCK_SHARE) {
    const kind = pickWorkVehicle(WORK_VEHICLES.filter((choice) => choice.fitsSpot));
    if (kind) makeWorkVehicle(car, kind);
  }
  return car;
}

// Cars appear in the spots just off the screen, and are removed once they're out of view again.
function updateLots(time) {
  nextLotCheckIn -= time;
  if (nextLotCheckIn > 0 && !fillLots) return;
  nextLotCheckIn = LOT_CHECK_TIME;

  parked = parked.filter((vehicle) => !vehicle.spot || distanceOffScreen(vehicle.x, vehicle.y) < 45);
  for (const lot of near.parking) {
    if (!lot.spots) findSpots(lot);
    for (const spot of lot.spots) {
      const off = distanceOffScreen(spot.x, spot.y);
      if (off > 45) spot.used = false; // You've left, so it can be a different car next time.
      if (spot.used || off > 30 || (off < 4 && !fillLots)) continue;
      spot.used = true; // Even an empty spot stays as it is while you're here.
      if (Math.random() >= LOT_FULLNESS) continue;
      if (vehiclesTouch(spot, player) || allVehicles().some((vehicle) => vehiclesTouch(spot, vehicle))) continue;
      parked.push(makeParkedCar(spot));
    }
  }
  fillLots = false;
}

// walking.js calls this when the game starts again somewhere.
function emptyLots() {
  for (const lot of MAP.parking) {
    for (const spot of lot.spots || []) spot.used = false;
  }
  fillLots = true;
}
