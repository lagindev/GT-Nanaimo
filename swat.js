// This file calls in the SWAT team and a police helicopter when a chase gets really out of hand.
// Two things bring them in at 5 stars: squishing too many pedestrians (it secretly counts them),
// or keeping the chase going for too long. They leave when the chase is over.

// ---------- Settings: change these numbers and see what happens! ----------

const SWAT_AFTER = 15;        // squish more than this many people in one chase and they're called in
const SWAT_TIME = 40;         // they're also called in after this many seconds at 5 stars
const SWAT_TRUCKS = 3;        // how many SWAT trucks come, as well as the police cars
const SWAT_ARMOR = 2;         // crashes do this many times less damage to a SWAT truck
const SWAT_EVERY = 2;         // seconds between one SWAT truck setting out and the next
const HELI_SPEED = 75;        // the helicopter's top speed, in metres per second (faster than any car)
const HELI_DISTANCE = 13;     // how far to the side of you it circles, in metres
const HELI_SEARCH = 30;       // the same, while it searches for you
const HELI_VOLUME = 0.5;      // 0 is silent

// It counts as police, so it follows all the same rules as a police car.
const SWAT_TYPE = { name: "police", isSwat: true, length: 6.8, width: 2.5, color: "#23292e", stripe: "#3b444b", lights: ["#ff2a2a", "#2a6bff"] };

let squishCount = 0;     // people squished during this chase
let fiveStarTime = 0;    // how many seconds this chase has been at 5 stars
let swatCalled = false;
let nextSwatIn = 0;
let swatDamage = [];     // the damage on SWAT trucks that lost you, for when they catch up again
let helicopter = null;   // null means there isn't one

function isSwat(vehicle) {
  return vehicle.type !== undefined && vehicle.type.isSwat === true;
}

// ---------- Calling them in ----------

// rescue.js calls this each time you squish someone, after your stars go up.
function countSquish() {
  squishCount = squishCount + 1;
  if (squishCount > SWAT_AFTER && wantedLevel === MAX_WANTED) callSwat();
}

function callSwat() {
  if (swatCalled) return;
  swatCalled = true;
  nextSwatIn = SWAT_EVERY;
  if (helicopter === null) helicopter = makeHelicopter();
  helicopter.leaving = false;
}

// chase.js calls this when a chase ends. The trucks drive home with the police cars.
function endSwat() {
  squishCount = 0;
  fiveStarTime = 0;
  swatCalled = false;
  swatDamage = [];
  if (helicopter) helicopter.leaving = true;
}

// chase.js calls this about 60 times a second during a chase.
// If a truck blows up or loses you, another one comes.
function updateSwat(time) {
  fiveStarTime = wantedLevel === MAX_WANTED ? fiveStarTime + time : 0;
  if (fiveStarTime > SWAT_TIME) callSwat();
  if (!swatCalled || splashTime > 0) return;
  nextSwatIn -= time;
  if (nextSwatIn > 0) return;
  const here = responders.filter((responder) => isSwat(responder) && isChaser(responder)).length;
  if (here >= SWAT_TRUCKS) return;
  nextSwatIn = sendBackup(SWAT_TYPE) ? SWAT_EVERY : 0.6; // If there was no good road, try again soon.
}

// ---------- The helicopter ----------

// It starts just off the screen, in a random direction.
function makeHelicopter() {
  const angle = Math.random() * Math.PI * 2;
  const far = Math.hypot(canvas.width, canvas.height) / 2 / WIDEST_ZOOM + 40;
  return {
    x: player.x + Math.cos(angle) * far,
    y: player.y + Math.sin(angle) * far,
    speedX: 0,
    speedY: 0,
    angle: angle + Math.PI,
    circle: angle, // which side of you it's on
    spin: 0, // turns the blades
    lightX: player.x, // where its searchlight is pointing
    lightY: player.y,
    leaving: false,
  };
}

// game.js calls this about 60 times a second. Buildings don't matter when you can fly!
function updateHelicopter(time) {
  if (helicopter === null) {
    updateChopper(0);
    return;
  }
  const heli = helicopter;
  heli.spin += time * 22;
  heli.circle += time * 0.35;

  const goal = knownPlace(); // hiding.js
  // How fast do we want to go, and which way?
  let wantX;
  let wantY;
  if (heli.leaving) {
    const away = Math.atan2(heli.y - player.y, heli.x - player.x);
    wantX = Math.cos(away) * HELI_SPEED;
    wantY = Math.sin(away) * HELI_SPEED;
  } else {
    // Match your speed, and drift toward a place beside you. If it can't see you, it circles wider to search.
    const moving = isHidden() ? 0 : player.speed;
    const reach = isHidden() ? HELI_SEARCH : HELI_DISTANCE;
    wantX = Math.cos(goal.angle) * moving + (goal.x + Math.cos(heli.circle) * reach - heli.x) * 1.2;
    wantY = Math.sin(goal.angle) * moving + (goal.y + Math.sin(heli.circle) * reach - heli.y) * 1.2;
    const tooFast = Math.hypot(wantX, wantY) / HELI_SPEED;
    if (tooFast > 1) {
      wantX /= tooFast;
      wantY /= tooFast;
    }
  }
  // It's heavy, so it changes speed smoothly.
  const change = 1 - Math.exp(-2 * time);
  heli.speedX += (wantX - heli.speedX) * change;
  heli.speedY += (wantY - heli.speedY) * change;
  heli.x += heli.speedX * time;
  heli.y += heli.speedY * time;

  // Face the way it's flying, or face you when it's hovering.
  const isFlying = heli.leaving || Math.hypot(heli.speedX, heli.speedY) > 8;
  const facing = isFlying ? Math.atan2(heli.speedY, heli.speedX) : Math.atan2(goal.y - heli.y, goal.x - heli.x);
  heli.angle += turnBetween(heli.angle, facing) * (1 - Math.exp(-2.5 * time));

  // The searchlight is a little slow to follow you.
  const follow = 1 - Math.exp(-6 * time);
  // While it searches, the light sweeps from side to side.
  const sweep = isHidden() ? 14 : 0;
  heli.lightX += (goal.x + Math.cos(heli.spin / 15) * sweep - heli.lightX) * follow;
  heli.lightY += (goal.y + Math.sin(heli.spin / 11) * sweep - heli.lightY) * follow;

  const off = distanceOffScreen(heli.x, heli.y);
  updateChopper(isGameOver() ? 0 : Math.max(0, 1 - off / 80) * HELI_VOLUME); // sound.js
  if (heli.leaving && off > 80) helicopter = null;
}

// ---------- Drawing ----------

// emergency.js calls this to draw the top of a SWAT truck. "l" is its length and "w" is its width.
function drawSwatRoof(l, w) {
  pen.fillStyle = "#14181b"; // armour plates
  pen.fillRect(-l / 2 + 0.3, -w / 2 + 0.5, l - 2.4, w - 1);
  pen.fillStyle = "#4a545b"; // the roof hatch
  pen.fillRect(-l / 2 + 0.5, -0.4, 0.8, 0.8);
  pen.fillStyle = "white";
  pen.font = "bold 1.1px system-ui, sans-serif";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText("SWAT", -0.7, 0.05);
  pen.textBaseline = "alphabetic";
}

// game.js calls this after the buildings, because the helicopter is above everything.
function drawHelicopter() {
  if (helicopter === null || distanceOffScreen(helicopter.x, helicopter.y) > 20) return;
  const heli = helicopter;
  if (!heli.leaving) drawSearchlight(heli);

  // Its shadow is on the ground, far below.
  pen.save();
  pen.translate(heli.x + 5, heli.y + 7);
  pen.rotate(heli.angle);
  pen.fillStyle = "rgba(0, 0, 0, 0.25)";
  pen.beginPath();
  pen.ellipse(0.5, 0, 2.6, 1.3, 0, 0, Math.PI * 2);
  pen.fill();
  pen.fillRect(-6.5, -0.25, 5, 0.5);
  pen.restore();

  pen.save();
  pen.translate(heli.x, heli.y);
  pen.rotate(heli.angle);
  pen.lineCap = "butt";
  // The landing skids, then the tail with its small fin.
  pen.fillStyle = "#14181b";
  pen.fillRect(-1.8, -1.55, 4, 0.22);
  pen.fillRect(-1.8, 1.33, 4, 0.22);
  pen.fillStyle = "#1f3f7a";
  pen.fillRect(-6.8, -0.3, 5.5, 0.6);
  pen.fillRect(-6.9, -1.1, 0.8, 2.2);
  // The body, with a white stripe and a big window at the front.
  pen.strokeStyle = "#0f1a2c";
  pen.lineWidth = 0.15;
  pen.beginPath();
  pen.ellipse(0.5, 0, 2.7, 1.35, 0, 0, Math.PI * 2);
  pen.fill();
  pen.stroke();
  pen.fillStyle = "#f4f6f7";
  pen.fillRect(-1.3, -1.05, 0.7, 2.1);
  pen.fillStyle = "#9fd0e6";
  pen.beginPath();
  pen.ellipse(1.7, 0, 1.2, 0.95, 0, -Math.PI / 2, Math.PI / 2);
  pen.fill();
  // A red light and a blue light take turns on the tail.
  pen.fillStyle = Math.floor(lightClock * 5) % 2 === 0 ? "#ff2a2a" : "#2a6bff";
  pen.beginPath();
  pen.arc(-6.5, 0, 0.35, 0, Math.PI * 2);
  pen.fill();
  // The blades spin so fast that they look like a faint circle.
  pen.fillStyle = "rgba(220, 230, 235, 0.16)";
  pen.beginPath();
  pen.arc(0, 0, 5.6, 0, Math.PI * 2);
  pen.fill();
  pen.rotate(heli.spin);
  pen.fillStyle = "rgba(20, 24, 27, 0.75)";
  pen.fillRect(-5.6, -0.16, 11.2, 0.32);
  pen.fillRect(-0.16, -5.6, 0.32, 11.2);
  pen.fillStyle = "#3b444b";
  pen.beginPath();
  pen.arc(0, 0, 0.4, 0, Math.PI * 2);
  pen.fill();
  pen.restore();
}

// A beam that gets wider, ending in a bright circle on the ground.
function drawSearchlight(heli) {
  const size = 5;
  const angle = Math.atan2(heli.lightY - heli.y, heli.lightX - heli.x);
  const acrossX = -Math.sin(angle);
  const acrossY = Math.cos(angle);
  pen.save();
  pen.fillStyle = "rgba(255, 246, 190, 0.16)";
  pen.beginPath();
  pen.moveTo(heli.x + acrossX * 0.4, heli.y + acrossY * 0.4);
  pen.lineTo(heli.lightX + acrossX * size, heli.lightY + acrossY * size);
  pen.lineTo(heli.lightX - acrossX * size, heli.lightY - acrossY * size);
  pen.lineTo(heli.x - acrossX * 0.4, heli.y - acrossY * 0.4);
  pen.closePath();
  pen.fill();
  pen.fillStyle = "rgba(255, 246, 190, 0.28)";
  pen.beginPath();
  pen.arc(heli.lightX, heli.lightY, size, 0, Math.PI * 2);
  pen.fill();
  pen.restore();
}
