// This file adds concrete blocks and barbed wire to the police roadblocks.
// Concrete stops everything, even big trucks and SWAT trucks. Barbed wire slows you down and damages you.

// ---------- Settings: change these numbers and see what happens! ----------

const CONCRETE_STARS = 4;     // how many stars you need before roadblocks have them (6 turns them off)
const CONCRETE_GAP = 5;       // how far in front of the police cars the blocks go, in metres
const BLOCK_LENGTH = 2.6;     // the size of each concrete block, in metres
const BLOCK_WIDTH = 1.1;
const WIRE_SHOULDER = 5;      // how far the wire reaches past each side of the road, in metres
const WIRE_SPEED = 3.5;       // the fastest anything can move through wire, in metres per second (3.5 is about 13 km/h)
const WIRE_GRAB = 60;         // how quickly wire slows you down (bigger is quicker)
const BARRIER_STAY = 8;       // seconds they stay after the roadblock ends (they go sooner if you can't see them)

let barriers = []; // one for each roadblock that still has its blocks and wire on the road
let concrete = []; // every block from all of them
let wire = [];     // every piece of wire

// Is this touching a concrete block, or barbed wire?
function touchesConcrete(thing) {
  return concrete.some((block) => vehiclesTouch(block, thing));
}

function isInWire(thing) {
  return wire.some((piece) => vehiclesTouch(piece, thing));
}

// ---------- Putting them on the road ----------

// Where would the blocks and wire go? They stretch across the road, on your side of the police cars.
// The answer is null if something is in the way.
function planBarrier(step, place) {
  const angle = Math.atan2(step.dy, step.dx) + Math.PI / 2;
  // "back" is metres toward the player, and "side" is metres to the right of the road's middle.
  function makePiece(back, side, length, width) {
    const x = place.x - step.dx * back - step.dy * side;
    const y = place.y - step.dy * back + step.dx * side;
    return { x, y, angle, length, width, speed: 0 };
  }
  function isBlocked(piece) {
    return hasCrashed(piece) || isDeepWater(piece.x, piece.y); // a building or the water
  }
  function touchesVehicle(piece) {
    return vehiclesTouch(piece, player) || allVehicles().some((vehicle) => vehiclesTouch(piece, vehicle));
  }

  // Blocks go all the way across, so there's no gap to drive through.
  const spacing = BLOCK_LENGTH + 0.15;
  const count = Math.ceil((step.road.w + 1) / spacing);
  const blocks = [];
  for (let i = 0; i < count; i++) {
    const block = makePiece(CONCRETE_GAP, (i - (count - 1) / 2) * spacing, BLOCK_LENGTH, BLOCK_WIDTH);
    if (touchesVehicle(block)) return null;
    if (!isBlocked(block)) blocks.push(block);
  }

  // Wire goes in front of the blocks, then carries on past both sides of the road.
  const pieces = [];
  const edge = (count * spacing) / 2;
  const wireLength = 2;
  for (const direction of [-1, 1]) {
    for (let side = wireLength / 2; side < edge + WIRE_SHOULDER; side += wireLength) {
      const piece = makePiece(CONCRETE_GAP + 1.5, side * direction, wireLength, 1.2);
      if (touchesVehicle(piece)) {
        if (side < edge) return null;
        break;
      }
      // Past the side of the road, stop at a building, the water or another road.
      const road = findRoad(piece.x, piece.y);
      if (side > edge && (isBlocked(piece) || (road && road !== step.road))) break;
      if (!isBlocked(piece)) pieces.push(piece);
    }
  }
  return { blocks, wire: pieces, time: BARRIER_STAY, owner: null };
}

// roadblocks.js calls this when the police cars are in place.
function addBarrier(barrier) {
  barrier.owner = roadblock;
  barriers.push(barrier);
  listPieces();
}

function removeBarriers() {
  barriers = [];
  listPieces();
}

function listPieces() {
  concrete = barriers.flatMap((barrier) => barrier.blocks);
  wire = barriers.flatMap((barrier) => barrier.wire);
}

// ---------- Every moment ----------

// game.js calls this about 60 times a second. It clears the road once a roadblock is over,
// so traffic isn't stuck there forever.
function updateBarriers(time) {
  if (barriers.length === 0) return;
  barriers = barriers.filter(function (barrier) {
    if (barrier.owner === roadblock) return true; // The police are still waiting there.
    barrier.time -= time;
    const isUnseen = barrier.blocks.concat(barrier.wire).every((piece) => distanceOffScreen(piece.x, piece.y) > 3);
    return barrier.time > 0 && !isUnseen;
  });
  listPieces();
}

// Wire grabs the player's tires. game.js calls this before moving the player's vehicle.
function slowInWire(time) {
  const isCaught = isInWire(player);
  if (isCaught) {
    if (!player.inWire && Math.abs(player.speed) > 1) {
      playWire();
      damagePlayer(player.speed);
    }
    const most = Math.sign(player.speed) * WIRE_SPEED;
    if (Math.abs(player.speed) > WIRE_SPEED) player.speed = moveToward(player.speed, most, WIRE_GRAB * time);
  }
  player.inWire = isCaught;
}

// ---------- Drawing ----------

function drawBarriers() {
  for (const barrier of barriers) {
    pen.globalAlpha = Math.max(0, Math.min(1, barrier.time)); // They fade away in the last second.
    for (const piece of barrier.wire) drawWire(piece);
    for (const block of barrier.blocks) drawConcrete(block);
  }
  pen.globalAlpha = 1;
}

function drawConcrete(block) {
  const l = block.length;
  const w = block.width;
  pen.save();
  pen.translate(block.x, block.y);
  pen.fillStyle = "rgba(0, 0, 0, 0.3)"; // shadow
  pen.save();
  pen.translate(0.25, 0.3);
  pen.rotate(block.angle);
  pen.fillRect(-l / 2, -w / 2, l, w);
  pen.restore();
  pen.rotate(block.angle);
  pen.fillStyle = "#a9aba6"; // the sloping sides
  pen.fillRect(-l / 2, -w / 2, l, w);
  pen.fillStyle = "#dcdcd4"; // the flat top
  pen.fillRect(-l / 2, -w * 0.2, l, w * 0.4);
  pen.fillStyle = "#e8792b"; // orange reflectors
  pen.fillRect(-l / 2 + 0.15, -w * 0.2, 0.3, w * 0.4);
  pen.fillRect(l / 2 - 0.45, -w * 0.2, 0.3, w * 0.4);
  pen.restore();
}

// Barbed wire is a row of loops, with little spikes.
function drawWire(piece) {
  const r = piece.width / 2;
  pen.save();
  pen.translate(piece.x, piece.y);
  pen.rotate(piece.angle);
  pen.lineWidth = 0.1;
  pen.strokeStyle = "#d5dade";
  pen.beginPath();
  for (let x = -piece.length / 2; x < piece.length / 2 - 0.01; x += 0.5) {
    pen.moveTo(x + r, 0);
    pen.arc(x, 0, r, 0, Math.PI * 2);
  }
  pen.stroke();
  pen.strokeStyle = "#3b4247";
  pen.beginPath();
  for (let x = -piece.length / 2; x < piece.length / 2 - 0.01; x += 0.5) {
    for (const y of [-r, r]) {
      pen.moveTo(x - 0.16, y - 0.16);
      pen.lineTo(x + 0.16, y + 0.16);
      pen.moveTo(x - 0.16, y + 0.16);
      pen.lineTo(x + 0.16, y - 0.16);
    }
  }
  pen.stroke();
  pen.restore();
}
