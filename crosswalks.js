// This file adds zebra crosswalks at the traffic lights, and helps pedestrians use them.
// People wait for a red light before they cross, and drivers who are turning wait for them.

// ---------- Settings: change these numbers and see what happens! ----------

const CROSSWALK_WIDTH = 3;    // how wide the crosswalks are, in metres (0 turns them off)
const STRIPE_WIDTH = 0.6;     // how wide each white stripe is, and each gap, in metres
const CROSS_CHANCE = 0.6;     // how often someone who reaches a crosswalk decides to cross (1 is always)
const CROSS_SPEED = 2.2;      // how fast they cross, in metres per second
const CROSS_REST = 12;        // seconds before they think about crossing again
const CROSSWALK_REACH = 6;    // how close to a crosswalk they have to be to use it, in metres

const FASTEST_CROSS = 3;      // they hurry up to this speed on very wide streets

let crosswalks = [];
let crossings = []; // ways to get across. Most use one crosswalk, but a street with a divider needs two.

// ---------- Working out where they go ----------

// game.js calls this once, when the game starts.
function setUpCrosswalks() {
  if (CROSSWALK_WIDTH <= 0) return;
  const streets = MAP.roads.filter((road) => road.kmh);
  for (const signal of MAP.signals) {
    const [x, y] = signal.p;
    const reach = signal.r + 30;
    const close = streets.filter(function (road) {
      return road.right > x - reach && road.left < x + reach && road.bottom > y - reach && road.top < y + reach;
    });
    for (const road of close) {
      // Does this street go into the intersection here? It could be from either end.
      for (let i = 0; i < road.p.length / 2 - 1; i++) {
        const startsInside = isInSignal(signal, road, i);
        const endsInside = isInSignal(signal, road, i + 1);
        if (startsInside && !endsInside) addCrosswalk(signal, road, i, 1, close);
        if (!startsInside && endsInside) addCrosswalk(signal, road, i + 1, -1, close);
      }
    }
  }
  for (const crosswalk of crosswalks) {
    for (const side of [0, 1]) addCrossing(crosswalk, side);
  }
}

// Find the way across from one end of a crosswalk. If the far end is still in the street,
// carry on along the next crosswalk. That's how people get across a street with a divider.
function addCrossing(crosswalk, side) {
  if (!crosswalk.ends[side].isSafe) return;
  const used = [crosswalk];
  const points = [crosswalk.ends[side], crosswalk.ends[1 - side]];
  while (!points[points.length - 1].isSafe) {
    const last = points[points.length - 1];
    let nearest = 10;
    let next = null;
    for (const other of crosswalks) {
      if (other.signal !== crosswalk.signal || other.group !== crosswalk.group || used.includes(other)) continue;
      for (const i of [0, 1]) {
        const distance = Math.hypot(other.ends[i].x - last.x, other.ends[i].y - last.y);
        const far = other.ends[1 - i];
        // It must take us farther from where we started.
        const isOnward = Math.hypot(far.x - points[0].x, far.y - points[0].y) > Math.hypot(last.x - points[0].x, last.y - points[0].y) + 3;
        if (distance < nearest && isOnward) {
          nearest = distance;
          next = { other, points: [other.ends[i], far] };
        }
      }
    }
    if (next === null) return; // There's no way to the other side.
    used.push(next.other);
    points.push(...next.points);
  }

  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  const speed = Math.max(CROSS_SPEED, Math.min(FASTEST_CROSS, length / (TURN_TIME - 3)));
  const seconds = length / speed + 1.5; // with a little extra, to be safe
  if (seconds < TURN_TIME) crossings.push({ crosswalks: used, points, speed, seconds });
}

function isInSignal(signal, road, i) {
  return Math.hypot(road.p[i * 2] - signal.p[0], road.p[i * 2 + 1] - signal.p[1]) <= signal.r;
}

// Follow a road away from an intersection. Where are we after this many metres?
// "first" is the point to start from, and "way" is 1 or -1. The answer is null if the road ends first.
function placeAlongRoad(road, first, way, metres) {
  for (let from = first; from + way >= 0 && from + way < road.p.length / 2; from += way) {
    const step = makeStep(road, from, from + way);
    const length = Math.hypot(step.endX - step.x, step.endY - step.y);
    if (metres <= length) {
      return { x: step.x + step.dx * metres, y: step.y + step.dy * metres, dx: step.dx, dy: step.dy, from, to: from + way, share: metres / length };
    }
    metres -= length;
  }
  return null;
}

// Would a crosswalk here be on top of a street that crosses this one?
function isOnCrossStreet(place, road, streets) {
  return streets.some(function (other) {
    for (let i = 0; i < other.p.length / 2 - 1; i++) {
      const step = makeStep(other, i, i + 1);
      if (Math.abs(step.dx * place.dx + step.dy * place.dy) > 0.85) continue; // It goes the same way as us.
      const piece = { p: [step.x, step.y, step.endX, step.endY] };
      for (const along of [-CROSSWALK_WIDTH / 2, CROSSWALK_WIDTH / 2]) {
        for (const across of [-road.w / 2, 0, road.w / 2]) {
          const x = place.x + place.dx * along - place.dy * across;
          const y = place.y + place.dy * along + place.dx * across;
          if (distanceToLine(piece, x, y) < other.w / 2 + 0.3) return true;
        }
      }
    }
    return false;
  });
}

function addCrosswalk(signal, road, first, way, streets) {
  // Start in the intersection and move away from it until there's room.
  for (let metres = CROSSWALK_WIDTH / 2; metres < signal.r + 20; metres += 0.5) {
    const place = placeAlongRoad(road, first, way, metres);
    if (place === null) return;
    if (isOnCrossStreet(place, road, streets)) continue;

    // Drivers have to stop before the crosswalk, so the stop line moves too.
    const stop = placeAlongRoad(road, first, way, metres + CROSSWALK_WIDTH / 2 + 1);
    if (stop === null) return;
    const oldName = first + way + ">" + first;
    const line = road.stops && road.stops[oldName];
    if (line) {
      delete road.stops[oldName];
      road.stops[stop.to + ">" + stop.from] = line;
      line.p = [stop.x, stop.y];
      line.share = 1 - stop.share; // Drivers come from the other end.
      line.angle = Math.atan2(-stop.dy, -stop.dx);
    }

    const angle = Math.atan2(place.dy, place.dx);
    const side = road.w / 2 + 1.7; // people wait this far from the middle of the road
    const ends = [-side, side].map(function (across) {
      const x = place.x - place.dy * across;
      const y = place.y + place.dx * across;
      return { x, y, isSafe: !streets.some((street) => distanceToLine(street, x, y) < street.w / 2 + ROAD_EDGE) };
    });
    crosswalks.push({
      x: place.x,
      y: place.y,
      angle,
      road,
      signal,
      group: Math.abs(Math.cos(angle - signal.angle)) > 0.7 ? 0 : 1, // which lights stop the traffic here (see lights.js)
      from: place.from,
      to: place.to,
      share: place.share,
      ends,
      walkers: 0, // how many people are on it now
    });
    return;
  }
}

// ---------- People crossing ----------

// Is there a crosswalk right here, and do they feel like crossing? The answer is null if not.
function chooseCrosswalk(person) {
  if (person.crossRest > 0) return null;
  const choices = near.crossings.filter(function ({ points }) {
    return Math.hypot(points[0].x - person.x, points[0].y - person.y) < CROSSWALK_REACH;
  });
  if (choices.length === 0) return null;
  person.crossRest = CROSS_REST;
  if (Math.random() > CROSS_CHANCE) return null;
  const way = pickOne(choices); // At a corner, they could go either way.
  const end = way.points[way.points.length - 1];
  if (!canStand(way.points[0].x, way.points[0].y, []) || !canStand(end.x, end.y, [])) return null;
  return { way, next: 0, hasStarted: false, time: 0 };
}

// people.js calls this instead of letting them wander.
function useCrosswalk(person, time) {
  const crossing = person.crossing;
  const { points, speed, seconds, crosswalks: used } = crossing.way;
  const goal = points[crossing.next];
  const distance = Math.hypot(goal.x - person.x, goal.y - person.y);
  const direction = Math.atan2(goal.y - person.y, goal.x - person.x);
  crossing.time += time;

  if (!crossing.hasStarted) {
    // Walk to the curb, then wait there for the light.
    if (distance < 0.5) {
      person.speed = 0;
      person.angle = Math.atan2(points[1].y - person.y, points[1].x - person.x);
      // Is there enough time to get across before the traffic here gets a green light?
      if (secondsUntilGreen(used[0]) > seconds) {
        crossing.hasStarted = true;
        crossing.next = 1;
        crossing.time = 0;
      } else if (crossing.time > 60) person.crossing = null;
      return;
    }
    const moved = walk(person, direction, STROLL_SPEED, time, STROLL_TURNS, vehiclesToAvoid(), isOnStreet);
    if (!moved || crossing.time > 60) person.crossing = null; // Something is in the way, so forget it.
    return;
  }

  // If a vehicle has been in the way for a long time, squeeze past it.
  const vehicles = crossing.time > seconds + 5 ? [] : vehiclesToAvoid();
  walk(person, direction, speed, time, STROLL_TURNS, vehicles);
  const isLast = crossing.next === points.length - 1;
  if (distance < (isLast ? 0.5 : 1.5) && !isLast) crossing.next += 1;
  else if (distance < 0.5 || crossing.time > seconds + 15) {
    person.crossing = null;
    person.crossRest = CROSS_REST;
    person.heading = person.angle;
  }
}

// people.js calls this after everyone has moved.
function countWalkers() {
  for (const crosswalk of near.crosswalks) crosswalk.walkers = 0;
  for (const person of people) {
    if (!person.crossing || !person.crossing.hasStarted) continue;
    for (const crosswalk of person.crossing.way.crosswalks) crosswalk.walkers += 1;
  }
}

// ---------- Drivers waiting for them ----------

// traffic.js asks how fast a driver can go and still stop before a crosswalk with people on it.
function safeSpeedForWalkers(vehicle) {
  let speed = Infinity;
  for (const crosswalk of near.crosswalks) {
    if (crosswalk.walkers === 0) continue;
    const path = vehicle.path;
    for (let k = vehicle.stepIndex; k < path.length - 1; k++) {
      const { road, from, to } = path[k].step;
      if (road !== crosswalk.road) continue;
      const sameWay = from === crosswalk.from && to === crosswalk.to;
      if (!sameWay && (from !== crosswalk.to || to !== crosswalk.from)) continue;
      const share = sameWay ? crosswalk.share : 1 - crosswalk.share;
      const at = path[k].at + (path[k + 1].at - path[k].at) * share - CROSSWALK_WIDTH / 2;
      const distance = at - vehicle.along - vehicle.length * 0.2 - 0.7; // from the front bumper
      if (distance > -1) speed = Math.min(speed, Math.sqrt(2 * 4 * Math.max(0, distance))); // Otherwise we're already on it.
    }
  }
  return speed;
}

// ---------- Drawing ----------

function drawCrosswalks() {
  for (const crosswalk of near.crosswalks) {
    if (distanceOffScreen(crosswalk.x, crosswalk.y) > 15) continue;
    const w = crosswalk.road.w;
    pen.save();
    pen.translate(crosswalk.x, crosswalk.y);
    pen.rotate(crosswalk.angle);
    pen.fillStyle = "#50555a"; // cover the lines in the middle of the road
    pen.fillRect(-CROSSWALK_WIDTH / 2 - 0.3, -w / 2, CROSSWALK_WIDTH + 0.6, w);
    pen.fillStyle = "#f2f4f4";
    // Fit as many stripes as we can, with the same space at both sides.
    const count = Math.floor((w / STRIPE_WIDTH - 1) / 2);
    const start = (-(count * 2 - 1) * STRIPE_WIDTH) / 2;
    for (let i = 0; i < count; i++) {
      pen.fillRect(-CROSSWALK_WIDTH / 2, start + i * STRIPE_WIDTH * 2, CROSSWALK_WIDTH, STRIPE_WIDTH);
    }
    pen.restore();
  }
}
