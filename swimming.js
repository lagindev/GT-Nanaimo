// This file lets the player swim. Walk into the water, jump out of a boat, or crash a car into the sea!
// You can't swim forever: a stamina bar runs down in the water, and fills up again when you get out.

// ---------- Settings: change these numbers and see what happens! ----------

const SWIM_SPEED = 1.39;      // metres per second (1.39 is 5 km/h)
const SWIM_TIME = 60;         // how many seconds you can swim before you're cooked
const REST_TIME = 15;         // how many seconds out of the water it takes to fill the bar again
const TIRED_TIME = 15;        // the bar turns red when this many seconds are left
const TIRED = "I can't swim much longer!";
const SWIM_COOKED = "You ran out of energy. Stay closer to shore!";

const staminaBox = document.getElementById("stamina");
const staminaBar = document.getElementById("stamina-bar");

let stamina = SWIM_TIME;      // how many seconds of swimming you have left
let wasSwimming = false;

function isSwimming() {
  return player.onFoot === true && isDeepWater(player.x, player.y); // chase.js
}

// Only the player can swim. Everyone else has to stay where they can stand.
function canWalkOrSwim(x, y, vehicles) {
  const person = { x: x, y: y, angle: 0, length: 0.7, width: 0.7 };
  return !hasCrashed(person) && !vehicles.some((vehicle) => vehiclesTouch(vehicle, person));
}

// game.js calls this after the "SPLASH!". The vehicle sinks, and you swim out of it.
function swimFromCar() {
  if (lastCar === player) lastCar = null;
  player = makePerson(player.x, player.y, player.angle);
  wasSwimming = true; // We already heard the splash.
}

// game.js calls this about 60 times a second.
function updateSwimming(time) {
  const swimming = isSwimming();
  if (!isGameOver()) {
    if (swimming) {
      if (!wasSwimming) playPlop(); // sound.js
      const before = stamina;
      stamina = Math.max(0, stamina - time);
      if (before > TIRED_TIME && stamina <= TIRED_TIME) say(TIRED); // boats.js
      if (stamina === 0) getCooked(SWIM_COOKED); // damage.js
    } else {
      stamina = Math.min(SWIM_TIME, stamina + (SWIM_TIME / REST_TIME) * time);
    }
  }
  wasSwimming = swimming;

  staminaBox.hidden = stamina >= SWIM_TIME || isGameOver();
  staminaBar.style.width = (stamina / SWIM_TIME) * 100 + "%";
  staminaBox.classList.toggle("tired", stamina <= TIRED_TIME);
}

// Only your head, shoulders and arms show above the water.
function drawSwimmer() {
  // Each arm reaches forward in turn.
  const stroke = player.speed > 0 ? player.steps * 2.6 : performance.now() / 500;
  const reach = player.speed > 0 ? 0.55 : 0.15;
  pen.save();
  pen.translate(player.x, player.y);
  pen.rotate(player.angle);
  pen.scale(PERSON_SIZE, PERSON_SIZE);

  // Ripples spread out around you and fade away.
  pen.strokeStyle = "#e6f2f4";
  pen.lineWidth = 0.07;
  for (const start of [0, 0.5]) {
    const ripple = (performance.now() / 1600 + start) % 1;
    pen.globalAlpha = 0.6 * (1 - ripple);
    pen.beginPath();
    pen.arc(0, 0, 0.5 + ripple * 0.8, 0, Math.PI * 2);
    pen.stroke();
  }
  pen.globalAlpha = 1;

  pen.strokeStyle = "#e0ac83";
  pen.lineWidth = 0.17;
  pen.lineCap = "round";
  pen.beginPath();
  for (const side of [-1, 1]) {
    pen.moveTo(0, side * 0.35);
    pen.lineTo(0.15 + Math.sin(stroke) * side * reach, side * 0.65);
  }
  pen.stroke();

  pen.fillStyle = SHIRT_COLOR;
  pen.beginPath();
  pen.ellipse(-0.05, 0, 0.22, 0.45, 0, 0, Math.PI * 2);
  pen.fill();
  dot(pen, 0.1, 0, 0.27, "#5a3a22"); // trees.js
  pen.restore();
}
