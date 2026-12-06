let rockets = [];
let sparks = [];
let echoes = [];
let flashes = [];
let clouds = [];
let cloudImage;
let trails;
let automatic = true;
let nextLaunch = 0;
let fishArrival = 0;
let quotePanel;
const fireworkColors = ["#ffbd69", "#ff5d8f", "#78efff", "#c29aff", "#a7ffb0", "#fff29a"];

async function setup() {
  createCanvas(windowWidth, windowHeight);
  pixelDensity(1);
  await loadScript("portal/uiSlim2.js");
  trails = createGraphics(width, height);
  trails.pixelDensity(1);
  textFont("sans-serif");
  quotePanel = document.getElementById("fish-quote");
  fishArrival = millis();

  // Paint a soft cloud once, then reuse it across the sky.
  cloudImage = createGraphics(400, 180);
  cloudImage.pixelDensity(1);
  cloudImage.noStroke();
  for (let i = 0; i < 24; i++) {
    const x = random(80, 320);
    const y = random(65, 115);
    const radius = random(30, 60);
    for (let edge = 12; edge > 0; edge--) {
      cloudImage.fill(160, 180, 215, 5);
      cloudImage.ellipse(x, y, radius * 2 + edge * 3, radius + edge * 3);
    }
  }
  for (let i = 0; i < 12; i++) {
    clouds.push({ x: random(), y: random(0.2, 0.95), size: random(0.7, 1.7), speed: random(0.006, 0.018) });
  }
}

function draw() {
  if (!trails) return;
  const step = min(deltaTime / 16.67, 2);
  if (trails.width !== width || trails.height !== height) trails.resizeCanvas(width, height);
  background("#070b1b");
  drawClouds(step, false);

  // Four rockets every 140 ms: about twenty times the original launch rate.
  if (automatic && millis() > nextLaunch) {
    launchVolley(random(width * 0.15, width * 0.85), random(height * 0.2, height * 0.65), 4);
    nextLaunch = millis() + 140;
  }
  for (let i = echoes.length - 1; i >= 0; i--) {
    if (millis() >= echoes[i].time) {
      explode(echoes[i], true);
      echoes.splice(i, 1);
    }
  }

  // Fade only the fireworks layer so the clouds stay soft and clean.
  trails.erase(32, 32);
  trails.noStroke();
  trails.rect(0, 0, width, height);
  trails.noErase();
  for (let i = rockets.length - 1; i >= 0; i--) {
    const rocket = rockets[i];
    const previousX = rocket.x;
    const previousY = rocket.y;
    rocket.x += rocket.vx * step;
    rocket.y -= rocket.speed * step;
    trails.stroke(rocket.color);
    trails.strokeWeight(3);
    trails.line(previousX, previousY + 18, rocket.x, rocket.y);
    if (rocket.y <= rocket.targetY) {
      explode(rocket);
      rockets.splice(i, 1);
    }
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const spark = sparks[i];
    const previousX = spark.x;
    const previousY = spark.y;
    spark.vx *= pow(0.985, step);
    spark.vy = spark.vy * pow(0.985, step) + 0.045 * step;
    spark.x += spark.vx * step;
    spark.y += spark.vy * step;
    spark.life -= step;
    spark.tint.setAlpha(255 * max(0, spark.life / spark.duration));
    trails.stroke(spark.tint);
    trails.strokeWeight(spark.size);
    trails.line(previousX, previousY, spark.x, spark.y);
    if (spark.life <= 0) sparks.splice(i, 1);
  }
  blendMode(ADD);
  image(trails, 0, 0);
  noFill();
  for (let i = flashes.length - 1; i >= 0; i--) {
    const flash = flashes[i];
    flash.life -= step;
    const tint = color(flash.color);
    tint.setAlpha(max(0, flash.life * 4));
    stroke(tint);
    strokeWeight(2);
    circle(flash.x, flash.y, (24 - flash.life) * 9);
    if (flash.life <= 0) flashes.splice(i, 1);
  }
  blendMode(BLEND);
  drawClouds(step, true);
  drawFlyingFish();
  drawControls();
}

function drawFlyingFish() {
  const time = (millis() - fishArrival) / 1000;
  const arrival = constrain(time / 4, 0, 1);
  const ease = 1 - pow(1 - arrival, 3);
  const panelWidth = quotePanel?.offsetWidth || min(550, width - 32);
  const panelHeight = quotePanel?.offsetHeight || 240;
  const destinationX = (width - panelWidth) / 2;
  const panelX = lerp(-panelWidth - 220, destinationX, ease);
  const panelY = max(190, height - panelHeight - 24) + sin(time * 1.6) * 5;
  if (quotePanel) quotePanel.style.transform = `translate(${panelX}px, ${panelY}px)`;

  push();
  translate(panelX + panelWidth * 0.62, panelY - 55);
  // Two strings suspend the quote panel beneath the flying fish.
  stroke(160, 220, 235, 180);
  strokeWeight(2);
  line(-35, 18, -panelWidth * 0.35, 55);
  line(35, 18, panelWidth * 0.2, 55);
  rotate(sin(time * 2.5) * 0.06);
  noStroke();
  fill("#ff8b59");
  const tail = sin(time * 12) * 12;
  triangle(-65, 0, -112, -36 + tail, -112, 36 + tail);
  fill("#ffd783");
  triangle(-20, -22, 10, -55, 35, -22);
  fill("#ffad65");
  ellipse(0, 0, 150, 76);
  fill("#ffe4a8");
  ellipse(12, 15, 115, 34);
  // Flapping fins make this fish comfortable in the sky.
  fill(120, 239, 255, 200);
  ellipse(-15, -12, 62, 16 + abs(sin(time * 10)) * 65);
  fill("#ffffff");
  circle(46, -13, 22);
  fill("#10233d");
  circle(51, -13, 10);
  noFill();
  stroke("#b95d45");
  strokeWeight(2);
  arc(58, 9, 20, 16, 0, PI);
  pop();
}

function drawClouds(step, foreground) {
  noStroke();
  for (let i = 0; i < clouds.length; i++) {
    if ((i % 3 === 0) !== foreground) continue;
    const cloud = clouds[i];
    cloud.x += cloud.speed * step / 60;
    if (cloud.x > 1.4) cloud.x = -0.4;
    const w = min(width * 0.65, 650) * cloud.size;
    const x = cloud.x * width;
    const y = cloud.y * height;
    // Nearby bursts tint the mist without flashing the whole screen.
    let light = null;
    for (const flash of flashes) {
      if (dist(x, y, flash.x, flash.y) < w * 0.65) light = flash;
    }
    if (light) {
      const tintColor = color(light.color);
      tintColor.setAlpha(foreground ? 100 : 160);
      tint(tintColor);
    } else {
      tint(140, 160, 200, foreground ? 65 : 100);
    }
    image(cloudImage, x - w / 2, y - w * 0.225, w, w * 0.45);
  }
  noTint();
}

function launchVolley(x, y, count = 10) {
  for (let i = 0; i < count; i++) {
    launchFirework(constrain(x + random(-100, 100), 0, width), y + random(-65, 65));
  }
}

function launchFirework(x, y) {
  if (rockets.length >= 100) return;
  rockets.push({ x, y: height + 10, vx: random(-1.5, 1.5),
    targetY: constrain(y, 105, max(105, height - 40)),
    speed: random(10, 18), color: random(fireworkColors) });
}

function explode(rocket, secondary = false) {
  const count = min(secondary ? 40 : 140, 10000 - sparks.length);
  const ring = random() < 0.3;
  const burstSpeed = random(5, 10);
  for (let i = 0; i < count; i++) {
    const angle = ring ? TWO_PI * i / count : random(TWO_PI);
    const speed = (ring ? burstSpeed : random(1, burstSpeed)) * (secondary ? 0.45 : 1);
    const duration = random(30, secondary ? 55 : 85);
    sparks.push({ x: rocket.x, y: rocket.y,
      vx: cos(angle) * speed, vy: sin(angle) * speed,
      tint: color(i % 7 === 0 ? "#ffffff" : rocket.color),
      size: random(1, 3), life: duration, duration });
  }
  if (!secondary) {
    flashes.push({ x: rocket.x, y: rocket.y, color: rocket.color, life: 24 });
    if (echoes.length < 120) {
      for (let i = 0; i < 3; i++) {
        echoes.push({ x: rocket.x + random(-95, 95), y: rocket.y + random(-70, 70),
          color: random(fireworkColors), time: millis() + random(250, 650) });
      }
    }
  }
}

function drawControls() {
  noStroke();
  fill("#070b1b");
  rect(0, 0, width, 96);
  fill("#f2f4ff");
  textSize(20);
  text("Fireworks × 20", 18, 28);
  textSize(12);
  fill("#aab5d4");
  text("Tap the clouds to unleash a volley", 18, 48);
  const style = { y: 60, width: 136, height: 28, fontSize: 12,
    bgColor: "#18233d", textColor: "#f2f4ff", rounding: 6 };
  if (uiButton(automatic ? "Auto: on" : "Auto: off", { ...style, x: 18 }).clicked) automatic = !automatic;
  if (uiButton("Unleash!", { ...style, x: 164 }).clicked) {
    launchVolley(random(width * 0.15, width * 0.85), height * 0.3, 20);
  }
}

function mousePressed() {
  if (mouseY > 96 && mouseX >= 0 && mouseX <= width && mouseY <= height) launchVolley(mouseX, mouseY);
}

function touchStarted() {
  for (const touch of touches) {
    if (touch.y > 96) launchVolley(touch.x, touch.y);
  }
  return false;
}
