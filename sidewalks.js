// This file adds sidewalks beside the streets, wherever there's room for one.
// The map doesn't say where they are, so we work it out from the roads and buildings.

// ---------- Settings: change these numbers and see what happens! ----------

const SIDEWALK_WIDTH = 2.8;   // how wide they are, in metres (0 turns them off)
const SIDEWALK_LIMIT = 80;    // streets this fast don't get one, in km/h (nobody walks beside the highway)
const SHORTEST_SIDEWALK = 8;  // leave out pieces shorter than this, in metres
const SLAB_LENGTH = 2;        // how far apart the lines between the slabs are, in metres
const SIDEWALK_COLOR = "#bdbcb3";
const SLAB_COLOR = "#a3a299"; // the lines between the slabs
const SIDEWALK_REACH = 15;    // people this close to a sidewalk walk over to it, in metres

// ---------- Working out where they go ----------

let unfinished = []; // streets nearby that we haven't worked out yet

// Get the sidewalks beside these roads. Each road is only worked out once, the first time you're near it.
// Streets you can see are done right away. The others wait their turn, so the game never stutters.
function findSidewalks(roads) {
  const halfWidth = canvas.width / 2 / WIDEST_ZOOM + 15;
  const halfHeight = canvas.height / 2 / WIDEST_ZOOM + 15;
  unfinished = [];
  const list = [];
  for (const road of roads) {
    const isInView = road.right > player.x - halfWidth && road.left < player.x + halfWidth &&
      road.bottom > player.y - halfHeight && road.top < player.y + halfHeight;
    if (!road.sidewalks && isInView) road.sidewalks = makeSidewalks(road);
    if (road.sidewalks) list.push(...road.sidewalks);
    else unfinished.push(road);
  }
  return list;
}

// game.js calls this about 60 times a second. It works out one more street each time.
function updateSidewalks() {
  const road = unfinished.pop();
  if (!road) return;
  road.sidewalks = makeSidewalks(road);
  near.sidewalks.push(...road.sidewalks);
}

function makeSidewalks(road) {
  const isStreet = road.kmh && road.kmh < SIDEWALK_LIMIT && road.name;
  if (!isStreet || SIDEWALK_WIDTH <= 0) return [];
  const reach = road.w / 2 + SIDEWALK_WIDTH + 1;
  function isClose(shape) {
    return shape.right > road.left - reach && shape.left < road.right + reach &&
      shape.bottom > road.top - reach && shape.top < road.bottom + reach;
  }
  const buildings = MAP.buildings.filter(isClose);
  const land = MAP.land.filter(isClose);
  const water = MAP.water.filter(isClose);
  // Checking the shoreline is slow work, so only do it for streets that are close to it.
  const isByWater = land.concat(water).some((shape) => hasPointIn(shape, road, reach + 30)) ||
    !isInsideAny(land, road.p[0], road.p[1]) || isInsideAny(water, road.p[0], road.p[1]);

  const sidewalks = [];
  for (const side of [-1, 1]) {
    const inside = lineBeside(road, side * (road.w / 2 + 0.3));
    const middle = lineBeside(road, side * (road.w / 2 + SIDEWALK_WIDTH / 2));
    const outside = lineBeside(road, side * (road.w / 2 + SIDEWALK_WIDTH));

    // Follow the line in small steps. Each time there's no room, finish this piece and start another.
    let piece = [];
    let isWet = false;
    let count = 0;
    function finish() {
      const sidewalk = { p: piece, side };
      if (lengthOf(piece) >= SHORTEST_SIDEWALK) {
        addBox(sidewalk);
        sidewalks.push(sidewalk);
      }
      piece = [];
    }
    for (let i = 0; i < middle.length - 2; i += 2) {
      const steps = Math.max(1, Math.ceil(Math.hypot(middle[i + 2] - middle[i], middle[i + 3] - middle[i + 1]) / 2));
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const places = [inside, middle, outside].map(function (line) {
          return { x: line[i] + ((line[i + 2] - line[i]) * k) / steps, y: line[i + 1] + ((line[i + 3] - line[i + 1]) * k) / steps };
        });
        const { x, y } = places[1];
        if (isByWater && count % 3 === 0) isWet = !isInsideAny(land, x, y) || isInsideAny(water, x, y); // every 6 metres
        count = count + 1;
        const hasRoom = !isWet && !places.some((place) => isInsideAny(buildings, place.x, place.y));
        if (hasRoom) piece.push(x, y);
        else finish();
      }
    }
    finish();
  }
  return sidewalks;
}

// Does this shape have a corner close to the road?
function hasPointIn(shape, road, reach) {
  const p = shape.p;
  for (let i = 0; i < p.length; i += 2) {
    if (p[i] > road.left - reach && p[i] < road.right + reach && p[i + 1] > road.top - reach && p[i + 1] < road.bottom + reach) return true;
  }
  return false;
}

// Make a line that runs beside a road. "across" is how many metres to the right of its middle.
function lineBeside(road, across) {
  const p = road.p;
  const line = [];
  for (let i = 0; i < p.length; i += 2) {
    // Which way does the road go, just before and just after this point?
    const before = Math.max(0, i - 2);
    const after = Math.min(p.length - 4, i);
    const angle1 = Math.atan2(p[before + 3] - p[before + 1], p[before + 2] - p[before]);
    const angle2 = Math.atan2(p[after + 3] - p[after + 1], p[after + 2] - p[after]);
    const half = Math.atan2(Math.sin(angle2 - angle1), Math.cos(angle2 - angle1)) / 2;
    const angle = angle1 + half;
    const distance = across / Math.max(0.6, Math.cos(half)); // Corners stick out a bit farther.
    line.push(p[i] - Math.sin(angle) * distance, p[i + 1] + Math.cos(angle) * distance);
  }
  return line;
}

function lengthOf(p) {
  let length = 0;
  for (let i = 0; i < p.length - 2; i += 2) length += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
  return length;
}

// ---------- Walking on them ----------

// Which way should this person go to follow the closest sidewalk?
// The answer is null if there isn't one close by.
function followSidewalk(person) {
  let nearest = SIDEWALK_REACH;
  let found = null;
  for (const sidewalk of near.sidewalks) {
    if (person.x < sidewalk.left - nearest || person.x > sidewalk.right + nearest) continue;
    if (person.y < sidewalk.top - nearest || person.y > sidewalk.bottom + nearest) continue;
    const p = sidewalk.p;
    for (let i = 0; i < p.length - 2; i += 2) {
      const length = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      if (length < 0.01) continue;
      const dx = (p[i + 2] - p[i]) / length;
      const dy = (p[i + 3] - p[i + 1]) / length;
      const along = Math.max(0, Math.min(length, (person.x - p[i]) * dx + (person.y - p[i + 1]) * dy));
      const x = p[i] + dx * along;
      const y = p[i + 1] + dy * along;
      const distance = Math.hypot(person.x - x, person.y - y);
      if (distance < nearest) {
        nearest = distance;
        found = { x, y, dx, dy, side: sidewalk.side };
      }
    }
  }
  if (found === null) return null;

  // Keep going the way they're facing, and aim for a spot a few metres ahead.
  // Everyone has their own favourite part of the sidewalk, so they don't all walk in one line.
  const forward = found.dx * Math.cos(person.heading) + found.dy * Math.sin(person.heading) < 0 ? -1 : 1;
  const across = (person.sidewalkSpot || 0.5) * found.side;
  const goalX = found.x + found.dx * forward * 4 - found.dy * across;
  const goalY = found.y + found.dy * forward * 4 + found.dx * across;
  return Math.atan2(goalY - person.y, goalX - person.x);
}

// ---------- Drawing ----------

// game.js calls this before it draws the roads, so the streets go on top at every corner.
function drawSidewalks(sidewalks) {
  pen.lineWidth = SIDEWALK_WIDTH;
  pen.lineCap = "butt";
  pen.strokeStyle = SIDEWALK_COLOR;
  for (const sidewalk of sidewalks) {
    trace(sidewalk);
    pen.stroke();
  }
  pen.strokeStyle = SLAB_COLOR;
  pen.setLineDash([0.12, SLAB_LENGTH - 0.12]);
  for (const sidewalk of sidewalks) {
    trace(sidewalk);
    pen.stroke();
  }
  pen.setLineDash([]);
  pen.lineCap = "round";
}
