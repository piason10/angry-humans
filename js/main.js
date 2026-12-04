// Ported from original src/main.py (MIT, Copyright (c) 2014 Estevao)
// pygame -> Canvas, pymunk -> Matter.js. 원본에서 바꾼 것은 docs/ORIGINAL.md 참고.
// 원본의 돼지(표적)·점수는 없앴다: 혐오 블록을 STARS[0](70%) 이상 부수면 클리어.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// 게임 좌표는 1200x675 그대로 두고, 캔버스의 실제 픽셀 수만 화면에 맞춰 늘린다.
// (1200x675로 그린 뒤 확대하면 글자와 그림이 흐려짐. 레티나·큰 창에서 선명하게)
let pixelScale = 1;
function fitCanvas() {
  const shown = canvas.getBoundingClientRect().width || 1200;
  pixelScale = Math.min(3, Math.max(1, shown * (window.devicePixelRatio || 1) / 1200));
  canvas.width = Math.round(1200 * pixelScale);
  canvas.height = Math.round(675 * pixelScale);
}
fitCanvas();
window.addEventListener('resize', fitCanvas);

// 물리 공간. 원본 중력 -700 px/s² (원본의 무중력 모드는 제거)
const engine = Matter.Engine.create();
engine.gravity.y = 1;
engine.gravity.scale = 0.0007;
const world = engine.world;

const birds = [];
const beams = [];
const columns = [];
let birdPath = [];

const ROPE_LENGTH = 90;
const sling_x = 135, sling_y = 450;
let mouse = { x: 0, y: 0 };
let mousePressed = false;
let gameState = 0; // 0 플레이, 1 일시정지, 2 도움말, 3 실패, 4 클리어
let t1 = 0; // 마지막 발사 시각(ms)
let t2 = 0;
let counter = 0;
let selected = 0; // 초상화로 고른 사람 (level.cast 안의 순서)

// 바닥: 원본은 y=60(화면 540)에 한 줄. 여기서는 돌 받침대 둘로 나눔 (사이는 낭떠러지)
const PLATFORMS = [[0, 300], [380, 1280]]; // [왼쪽 x, 오른쪽 x]
for (const [x1, x2] of PLATFORMS) {
  Matter.Composite.add(world, Matter.Bodies.rectangle((x1 + x2) / 2, 590, x2 - x1, 100, {
    isStatic: true, restitution: 0.95, friction: 1, label: 'floor',
  }));
}

const level = new Level(columns, beams, world);
const shotsLeft = () => level.shots.reduce((a, b) => a + b, 0);
// 파괴율: 부서지거나 낭떠러지로 떨어져 사라진 칸 / 처음 칸 수. (캡처는 여러 칸, 나머지 블록은 한 칸)
// (처음에는 40px 넘게 밀려난 블록도 셌지만, 맨 아래만 빼면 전부 '밀려나' 한 발에 끝나서 뺌.
//  쓰러져도 화면에 남아 있는 혐오 댓글은 아직 부서진 게 아니다.)
let totalCells = 0;
const countCells = () => [...columns, ...beams].reduce((n, b) => n + b.cells, 0);
function loadLevel() {
  level.load_level();
  totalCells = countCells();
  selected = 0;
}
function destructionRate() {
  return totalCells ? 1 - countCells() / totalCells : 0;
}
// 개발용 단계 선택: 내 컴퓨터에서 열었을 때만 (배포본에서는 ?level 도 무시하고 항상 처음부터)
const LOCAL = ['localhost', '127.0.0.1', '[::1]', ''].includes(location.hostname);
const params = new URLSearchParams(location.search);
level.number = LOCAL ? Number(params.get('level')) || 0 : 0; // ?level=6 (0~5 혐오 레벨, 6 META)
// 화면: title 첫 화면 -> intro 도입 글 -> play 게임 -> ending 엔딩. 개발 중 ?level 로 들어오면 바로 게임
let screen = LOCAL && params.has('level') ? 'play' : 'title';
let endStart = 0; // 엔딩이 시작된 시각 (ms)
// 화면이 바뀔 때: 검게 어두워졌다가(FADE ms) 바꾸고 다시 밝아진다
const FADE = 320;
let fade = null; // { t0: 시작 시각, act: 가장 어두울 때 할 일, done }
function fadeTo(act) { if (!fade) fade = { t0: performance.now(), act, done: false }; }
function drawFade() {
  if (!fade) return;
  const t = performance.now() - fade.t0;
  if (t >= FADE && !fade.done) { fade.act(); fade.done = true; }
  if (t >= FADE * 2) { fade = null; return; }
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
  ctx.globalAlpha = Math.min(1, t < FADE ? t / FADE : 2 - t / FADE);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1200, 675);
  ctx.globalAlpha = 1;
}
let introStart = 0, pageStart = 0; // 도입 글 창이 뜬 시각, 지금 장으로 넘어온 시각 (서서히 나타나게)
function startEnding() { screen = 'ending'; gameState = 5; endStart = performance.now(); }
const lastLevel = () => typeof level['build_' + (level.number + 1)] !== 'function';
if (LOCAL) {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:8px;bottom:8px;display:flex;gap:4px;font:700 14px sans-serif';
  for (let i = 0; i < 7; i++) {
    const a = document.createElement('a');
    a.href = '?level=' + i;
    a.textContent = i + 1;
    a.style.cssText = 'padding:4px 9px;border-radius:4px;text-decoration:none;color:#fff;background:' + (i === level.number ? '#e0457b' : '#444');
    bar.appendChild(a);
  }
  for (const [label, href] of [['처음', location.pathname], ['엔딩', '?ending=1']]) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = label;
    a.style.cssText = 'padding:4px 9px;border-radius:4px;text-decoration:none;color:#fff;background:#444';
    bar.appendChild(a);
  }
  document.body.appendChild(bar);
}
if (LOCAL && params.has('ending')) level.number = 6;
loadLevel();
if (LOCAL && params.has('ending')) startEnding();

// ---- 충돌 ----
// pymunk의 total_impulse 대신: 충돌 법선 방향 상대속도(px/s) x 환산질량
function impactImpulse(pair) {
  const a = pair.bodyA, b = pair.bodyB, n = pair.collision.normal;
  const rv = (a.velocity.x - b.velocity.x) * n.x + (a.velocity.y - b.velocity.y) * n.y;
  const invA = a.isStatic ? 0 : 1 / a.mass;
  const invB = b.isStatic ? 0 : 1 / b.mass;
  return Math.abs(rv) * 60 / (invA + invB);
}

// 충돌 법선 방향 상대속도 (px/s)
function impactSpeed(pair) {
  const a = pair.bodyA, b = pair.bodyB, n = pair.collision.normal;
  return Math.abs((a.velocity.x - b.velocity.x) * n.x + (a.velocity.y - b.velocity.y) * n.y) * 60;
}

const toRemove = new Set();
let BREAK_IMPULSE = 900; // 사람이 부딪혀 블록이 부서지는 충격량 (원본 1100, 블록이 늘어 낮춤)
let HIT_EXTRA = 35;   // 사람이 부딪히면 반지름 + 이만큼 안의 캡처 칸이 부서진다
let FALL_BREAK = 80;  // 무너지며 부딪히면 닿은 곳에서 이만큼 안의 캡처 칸이 부서진다
let META_SHATTER = 250; // META 부품이 무너지며 부딪혀 깨지는 속도. 420 -> 300 -> 200 -> 250 (일반 블록 SHATTER_SPEED는 200)
let META_BREAK = 900;   // 사람이 META 부품에 부딪혀 부서지는 충격량 (다른 블록은 BREAK_IMPULSE 900)
let SHATTER_SPEED = 200; // 무너지며 이 속도(px/s) 넘게 부딪힌 블록은 부서진다

function onCollision(e) {
  for (const pair of e.pairs) {
    const a = pair.bodyA, b = pair.bodyB;
    // pymunk처럼 탄성은 곱으로 (Matter 기본은 max라 나무가 튕겨 버림)
    pair.restitution = a.restitution * b.restitution;
    if (e.name !== 'collisionStart') continue;
    if (a.label === 'shard' || b.label === 'shard') continue; // 조각은 아무것도 부수지 않는다
    const find = (label) => (a.label === label ? a : b.label === label ? b : null);
    const bird = find('bird'), wood = find('wood');
    const ability = bird ? PEOPLE[bird.owner.type].ability : null;
    if (wood && ability === 'pierce' && bird.owner.pierce > 0) {
      // 10대 여자: 블록 4개까지 부수며 그대로 통과
      bird.owner.pierce -= 1;
      pair.isActive = false;
      effects.push({ kind: 'pierce', x: bird.position.x, y: bird.position.y, angle: Math.atan2(bird.velocity.y, bird.velocity.x), age: 0, life: 24 });
      damage(wood.owner, bird.position, bird.circleRadius + HIT_EXTRA);
      continue;
    }
    if (wood && ability === 'fire') {
      // 촛불 든 시민: 닿는 블록마다 불이 붙는다. 불은 한 번 쏠 때 전부 합쳐 FIRE_MAX개까지 (fireRoot가 센다)
      const first = !bird.owner.used;
      if (!bird.owner.fireRoot) bird.owner.fireRoot = { n: 0 };
      ignite(wood.owner, bird.position, 0, bird.owner.fireRoot);
      if (first) { // 처음 닿을 때는 부딪힌 충격으로 부수지 않는다
        bird.owner.used = true;
        bird.owner.hitTick = tickCount;
        continue;
      }
    }
    if (!bird && wood) {
      // 무너지며 세게 부딪힌 블록은 부서진다 (새 규칙, 원본에는 없음). META 타워 부품은 기준 속도를 따로 둔다
      const speed = impactSpeed(pair);
      for (const body of [pair.bodyA, pair.bodyB]) {
        if (body.label === 'wood' && speed > (body.owner.skin.includes('/meta/') ? META_SHATTER : SHATTER_SPEED)) {
          damage(body.owner, pair.collision.supports[0] || body.position, FALL_BREAK);
        }
      }
      continue;
    }
    if (bird && bird.owner.hitTick === undefined) bird.owner.hitTick = tickCount;
    if (bird && wood && impactImpulse(pair) > (wood.owner.skin.includes('/meta/') ? META_BREAK : BREAK_IMPULSE)) damage(wood.owner, bird.position, bird.circleRadius + HIT_EXTRA);
  }
}
Matter.Events.on(engine, 'collisionStart', onCollision);
Matter.Events.on(engine, 'collisionActive', onCollision);

// 블록에 피해를 준다. 기둥·들보·META 부품(한 칸)은 통째로 부서지고,
// 캡처는 맞은 자리 가까운 칸만 부서진다. along: 블록의 가로 방향 거리만 볼지 (충격파는 실제 거리)
const toSplit = new Set();
function damage(obj, point, radius, along = true) {
  const b = obj.body, cw = obj.length / obj.cells, cos = Math.cos(b.angle), sin = Math.sin(b.angle);
  const dx = point.x - b.position.x, dy = point.y - b.position.y;
  if (obj.cells === 1) { if (along || Math.hypot(dx, dy) < radius) toRemove.add(obj); return; }
  let nearest = 0, best = Infinity, hit = false;
  for (let i = 0; i < obj.cells; i++) {
    const lx = (i + 0.5) * cw - obj.length / 2;
    const d = along ? Math.abs(dx * cos + dy * sin - lx) : Math.hypot(dx - lx * cos, dy - lx * sin);
    if (d < best) { best = d; nearest = i; }
    if (d < radius) { obj.dead.add(i); hit = true; }
  }
  if (!hit && along) obj.dead.add(nearest);
  if (obj.dead.size) toSplit.add(obj);
}

// 부서질 칸은 조각으로 흩어지고, 남은 칸들은 이어진 덩어리마다 새 블록이 된다
const shards = [];
const SHARD_LIFE = 50; // 약 0.8초 (처음 80틱에서 줄임)
function split(obj) {
  const b = obj.body, n = obj.cells, cw = obj.length / n, h = obj.height;
  const cos = Math.cos(b.angle), sin = Math.sin(b.angle);
  const at = (lx, ly) => ({ x: b.position.x + lx * cos - ly * sin, y: b.position.y + lx * sin + ly * cos });
  const u = (i) => obj.u0 + (obj.u1 - obj.u0) * i / n;
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const alive = i < n && !obj.dead.has(i);
    if (alive && start < 0) start = i;
    if (!alive && start >= 0) { // start ~ i-1 칸이 남은 덩어리
      const k = i - start;
      const piece = new Polygon([0, 0], k * cw, h, world, 2 * k, obj.skin);
      Matter.Body.setPosition(piece.body, at((start + i) / 2 * cw - obj.length / 2, 0));
      Matter.Body.setAngle(piece.body, b.angle);
      Matter.Body.setVelocity(piece.body, b.velocity);
      Matter.Body.setAngularVelocity(piece.body, b.angularVelocity);
      piece.cells = k; piece.u0 = u(start); piece.u1 = u(i);
      beams.push(piece);
      start = -1;
    }
    if (i < n && !alive) { // 부서진 칸: 위아래로 잘라 조각으로
      const rows = Math.ceil(h / 40), ph = h / rows;
      for (let r = 0; r < rows; r++) {
        const p = at((i + 0.5) * cw - obj.length / 2, (r + 0.5) * ph - h / 2);
        const body = Matter.Bodies.rectangle(p.x, p.y, cw, ph, { friction: 0.5, label: 'shard', angle: b.angle });
        Matter.Body.setMass(body, 0.5);
        Matter.Body.setVelocity(body, { x: b.velocity.x + (Math.random() - 0.5) * 6, y: b.velocity.y - Math.random() * 4 });
        Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.3);
        Matter.Composite.add(world, body);
        shards.push({ body, im: obj.img, u0: u(i), u1: u(i + 1), v0: r / rows, v1: (r + 1) / rows, pw: cw, ph, age: 0 });
      }
      const c = at((i + 0.5) * cw - obj.length / 2, 0);
      effects.push({ kind: 'dust', x: c.x, y: c.y, age: 0, life: 18 });
    }
  }
  removeObject(obj);
}
function clearShards(all) {
  for (let i = shards.length - 1; i >= 0; i--) {
    if (all || shards[i].age >= SHARD_LIFE) { Matter.Composite.remove(world, shards[i].body); shards.splice(i, 1); }
  }
}

const STARS = [0.7, 0.8, 0.9]; // 별 1·2·3개 파괴율 (처음 80/90/100에서 낮춤). 별 1개 = 성공
let clearTick = null; // 파괴율이 처음 성공 기준을 넘긴 틱
const CLEAR_WAIT = 180;  // 그 뒤 최대 3초만 기다림 (계속 구르는 것이 있어도 끝나게)
let stillTick = null; // 다 멈춘 틱

function removeObject(obj) {
  Matter.Composite.remove(world, obj.body);
  for (const list of [birds, columns, beams]) {
    const i = list.indexOf(obj);
    if (i >= 0) list.splice(i, 1);
  }
}

function restart() {
  for (const list of [birds, columns, beams]) {
    for (const obj of [...list]) removeObject(obj);
  }
  toRemove.clear();
  toSplit.clear();
  fires.length = 0;
  clearShards(true);
  effects = [];
  birdPath = [];
  gameState = 0;
  clearTick = null;
  stillTick = null;
  loadLevel();
}

// ---- 입력 (마우스 + 터치) ----
function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * 1200 / r.width,
    y: (e.clientY - r.top) * 675 / r.height,
  };
}

function inRect(p, x, y, w, h) {
  return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
}

const BTN = {
  start: [550, 299, 100, 100], // 영어 제목 아랫변(268)과 사람들 머리(430)의 정확히 가운데
  introBack: [222, 0, 44, 44], // 세로 자리는 장마다 글 길이에 맞춰 그릴 때 정한다
  introNext: [934, 0, 44, 44],
  pause: [20, 20, 52, 50],
  help: [20, 78, 52, 50],
  restart: [20, 136, 52, 50], // 물음표 바로 아래
  home: [440, 288, 100, 100], // 화면 세로 가운데. 왼쪽부터 홈, 계속하기, 다시하기
  resume: [550, 288, 100, 100],
  pauseReplay: [660, 288, 100, 100],
  failReplay: [550, 400, 100, 100],
  clearReplay: [490, 430, 100, 100],
  next: [610, 430, 100, 100],
};
const portraitRect = (i) => [88 + i * 62, 18, 54, 56];

canvas.addEventListener('pointerdown', (e) => {
  mouse = pointerPos(e);
  if (fade) return; // 화면이 바뀌는 중에는 누르기를 받지 않는다
  canvas.setPointerCapture(e.pointerId);
  if (screen === 'play' && gameState === 0 && level.shots[selected] > 0 && inRect(mouse, 90, 360, 150, 180)) {
    mousePressed = true;
  }
});

canvas.addEventListener('pointermove', (e) => { mouse = pointerPos(e); });

canvas.addEventListener('pointerup', (e) => {
  mouse = pointerPos(e);
  if (mousePressed) {
    mousePressed = false;
    launchBird();
    return;
  }
  const p = mouse;
  if (fade) return;
  if (screen === 'title') { if (inRect(p, ...BTN.start)) { screen = 'intro'; introPage = 0; introStart = pageStart = performance.now(); } return; }
  if (screen === 'intro') { // 장을 넘기다가 마지막 장에서 게임 시작
    if (!inRect(p, ...INTRO_BOX)) screen = 'title'; // 창 바깥을 누르면 첫 화면으로
    else if (inRect(p, ...BTN.introBack)) { // 이전 장으로 (첫 장에서는 첫 화면으로)
      if (introPage > 0) { introPage -= 1; pageStart = performance.now(); }
      else screen = 'title';
    } else if (introPage < INTRO.length - 1) { introPage += 1; pageStart = performance.now(); }
    else fadeTo(() => { screen = 'play'; restart(); });
    return;
  }
  if (screen === 'ending') { // 질문이 다 뜬 뒤에 누르면 처음으로
    if (performance.now() - endStart > END_CLICK) fadeTo(() => { screen = 'title'; level.number = 0; restart(); });
    return;
  }
  if (gameState === 0) {
    if (inRect(p, ...BTN.pause)) gameState = 1;
    else if (inRect(p, ...BTN.help)) gameState = 2;
    else if (inRect(p, ...BTN.restart)) restart();
    for (let i = 0; i < level.cast.length; i++) if (level.shots[i] > 0 && inRect(p, ...portraitRect(i))) selected = i;
  } else if (gameState === 2) {
    gameState = 0; // 도움말은 아무 데나 누르면 닫힌다
  } else if (gameState === 1) {
    if (inRect(p, ...BTN.resume)) gameState = 0;
    else if (inRect(p, ...BTN.pauseReplay)) restart();
    else if (inRect(p, ...BTN.home)) fadeTo(() => { screen = 'title'; restart(); }); // 레벨은 그대로 둔다
  } else if (gameState === 3) {
    if (inRect(p, ...BTN.failReplay)) restart();
  } else if (gameState === 4) {
    if (inRect(p, ...BTN.clearReplay)) restart();
    else if (inRect(p, ...BTN.next)) fadeTo(() => { level.number += 1; restart(); });
  }
});

// 당기는 도중 브라우저가 손가락/마우스를 놓쳐도(창 밖으로 나감, 제스처로 끊김) 마지막 위치로 발사한다
for (const type of ['pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, () => {
    if (!mousePressed) return;
    mousePressed = false;
    launchBird();
  });
}
window.addEventListener('blur', () => { mousePressed = false; }); // 다른 창으로 넘어가면 당기기만 취소

function slingPull() {
  const dx = mouse.x - sling_x, dy = mouse.y - sling_y;
  const d = Math.hypot(dx, dy) || 1e-9;
  return { d: d, ux: dx / d, uy: dy / d };
}

const LAUNCH_BOOST = 1.1; // 원본보다 1.1배 빠르게 쏜다 (최대 사거리 약 1.2배. 1.2배 속도는 너무 멀리 가서 원본과의 중간으로)
const PIERCE_SLOW = 0.88; // 10대 여자 발사 속도 배율
function launchBird() {
  if (level.shots[selected] <= 0) return;
  const type = level.cast[selected];
  level.shots[selected] -= 1;
  if (level.shots[selected] === 0) { // 다 쓴 사람이면 남은 사람으로 넘어감
    const rest = level.shots.findIndex((n) => n > 0);
    if (rest >= 0) selected = rest;
  }
  t1 = performance.now();
  const s = slingPull();
  // 원본은 줄 안쪽에서 거리+10, 바깥에서 90으로 떨어지는 불연속이 있었음 -> 단조 증가로 정리
  const power = Math.min(s.d + 10, ROPE_LENGTH + 10);
  // 10대 여자는 뚫고 지나가도 느려지지 않아 너무 빨라 보여서 조금 천천히 쏜다
  const slow = PEOPLE[type].ability === 'pierce' ? PIERCE_SLOW : 1;
  const bird = new Bird(power * LAUNCH_BOOST * slow, { x: -s.ux, y: -s.uy }, 154, 156, world);
  bird.type = type;
  bird.launchTick = tickCount;
  bird.pierce = 4;
  birds.push(bird);
  if (shotsLeft() === 0) t2 = performance.now();
}

// ---- 능력 (전부 자동 발동, 한 번만). 사람마다 PEOPLE[].ability: split 분열, shout 외침, grow 무거워짐 ----
let tickCount = 0;
let effects = []; // 외침 충격파, 먼지

function autoAbility(bird) {
  if (bird.used) return;
  const ability = PEOPLE[bird.type].ability;
  if (ability === 'split') {
    // 발사 0.33초 뒤 3명으로 갈라진다 (그 전에 부딪히면 그대로)
    if (bird.hitTick !== undefined) { bird.used = true; return; }
    if (tickCount - bird.launchTick >= 20) { bird.used = true; splitBird(bird); }
  } else if (ability === 'grow') {
    // 발사 0.25초 뒤 커진다 (그 전에 부딪히면 그대로). 낮게 쏘면 정점이 없어 '내려올 때' 조건에서 바꿈
    if (bird.hitTick !== undefined) { bird.used = true; return; }
    if (tickCount - bird.launchTick >= 15) { bird.used = true; grow(bird); }
  } else if (ability === 'dash') {
    // 20대 남자: 발사 0.3초 뒤 날아가던 방향으로 급가속 (그 전에 부딪히면 그대로)
    if (bird.hitTick !== undefined) { bird.used = true; return; }
    if (tickCount - bird.launchTick >= 18) {
      bird.used = true;
      const v = bird.body.velocity, sp = Math.hypot(v.x, v.y) || 1;
      const k = Math.min(27, Math.max(sp * 1.5, 18)) / sp; // 1.8배는 너무 세서 1.4배로 낮췄다가 1.5배로 (한 스텝 27px까지)
      Matter.Body.setVelocity(bird.body, { x: v.x * k, y: v.y * k });
      Matter.Body.setMass(bird.body, DASH_MASS * (lastLevel() ? LAST_DASH_BOOST : 1)); // 돌진 중에는 묵직하게 꽂힌다
      bird.dashTick = tickCount;
    }
  } else if (ability === 'swing') {
    // 태극기 든 할아버지: 처음 부딪히고 0.1초 뒤 깃발을 휘두른다
    if (bird.hitTick !== undefined && tickCount - bird.hitTick >= 6) {
      bird.used = true;
      effects.push({ kind: 'swing', x: bird.body.position.x, y: bird.body.position.y, age: 0, life: 34 });
      toRemove.add(bird);
    }
  } else if (ability === 'shout') {
    // 처음 부딪히고 0.4초 뒤 외침 (그 전 0.2초는 숨을 들이쉬는 그림)
    if (bird.hitTick !== undefined && tickCount - bird.hitTick >= 24) { bird.used = true; shout(bird); }
  }
}

const SPLIT_MASS = 6.5; // 갈라진 세 사람의 무게 (기본 5에서 조금 올림)
const LAST_BOOST = 1.5; // 마지막 단계(META)에서만 20대 여자와 20대 남자를 조금 더 세게
const LAST_DASH_BOOST = 1.3; // 20대 남자는 1.5배가 조금 세서 따로 낮춤
const lastBoost = () => (lastLevel() ? LAST_BOOST : 1);
function splitBird(bird) {
  const v = bird.body.velocity, p = bird.body.position;
  Matter.Body.setMass(bird.body, SPLIT_MASS * lastBoost());
  for (const a of [-0.2, 0.2]) { // 위아래로 한 명씩 더
    const child = new Bird(0, { x: 0, y: 0 }, 0, 0, world);
    const c = Math.cos(a), s = Math.sin(a);
    Matter.Body.setPosition(child.body, { x: p.x, y: p.y + (a < 0 ? -40 : 40) });
    Matter.Body.setVelocity(child.body, { x: v.x * c - v.y * s, y: v.x * s + v.y * c });
    Matter.Body.setMass(child.body, SPLIT_MASS * lastBoost());
    child.type = bird.type;
    child.used = true;
    child.launchTick = bird.launchTick;
    birds.push(child);
  }
}

// 깃발 휘두르기: 앞쪽(오른쪽)으로 넓게 쓸어낸다. 가까운 곳은 부서지고, 그 밖은 앞으로 밀려난다
let DASH_MASS = 15; // 30은 너무 세서 12로 낮췄다가 조금 올림
let SWING_BREAK = 130; // 몸에서 앞쪽 반원(180도)으로 이 거리 안이 부서진다. 전에는 몸 앞 50 지점을 중심으로 한 반지름 95의 원이었다
const SWING_ARC = 220; // 부수는 부채꼴의 각도 (앞쪽을 가운데로, 180 -> 200 -> 360 -> 220)
const SWING_PUSH = 240;
function sweep(fx) {
  const c = { x: fx.x + 50, y: fx.y };
  for (const obj of [...columns, ...beams, ...birds]) {
    const d = Math.hypot(obj.body.position.x - c.x, obj.body.position.y - c.y);
    if (d > SWING_PUSH + 200) continue;
    if (obj.body.label === 'wood') { // fx = 할아버지 몸의 자리
      for (let i = 0; i < obj.cells; i++) { // 앞쪽(오른쪽)을 향한 부채꼴 안의 칸만 부순다
        const p = cellPoint(obj, i), ax = p.x - fx.x, ay = p.y - fx.y;
        const far = Math.hypot(ax, ay);
        if (far < SWING_BREAK && ax >= far * Math.cos(SWING_ARC / 2 * Math.PI / 180)) {
          if (obj.cells === 1) toRemove.add(obj);
          else { obj.dead.add(i); toSplit.add(obj); }
        }
      }
      breakTouching(obj, fx);
    }
    if (!toRemove.has(obj)) {
      const push = 5.5 * Math.max(0, 1 - d / SWING_PUSH); // 20 -> 17 -> 14 -> 11 -> 5.5
      Matter.Body.setVelocity(obj.body, { x: obj.body.velocity.x + push, y: obj.body.velocity.y - push * 0.3 });
    }
  }
}

// 촛불 번짐: 불이 붙은 칸은 FIRE_BURN 틱 뒤 타서 없어지고, 그 전에 닿는 거리(FIRE_REACH) 안의 모든 칸으로 옮겨 붙는다 (FIRE_GEN 번까지)
const fires = [];
const FIRE_SPREAD = 30, FIRE_BURN = 45, FIRE_REACH = 95; // 닿는 거리 85 -> 110 -> 75 -> 80 -> 95 (110, 100, 97도 해 봄)
const FIRE_MAX = 6; // 촛불 하나에서 나오는 불의 최대 개수 (처음 붙은 불 포함)
let FIRE_GEN = 2; // 옮겨 붙은 불이 다시 번지는 횟수 (횟수를 늘린 것은 잘못 이해한 것이라 처음 값으로 되돌림)
function cellPoint(obj, i) {
  const b = obj.body, lx = (i + 0.5) * obj.length / obj.cells - obj.length / 2;
  return { x: b.position.x + lx * Math.cos(b.angle), y: b.position.y + lx * Math.sin(b.angle) };
}
// point에서 reach 안에 있는 칸들을 가까운 순서로 (이미 불붙은 칸은 뺌)
function cellsNear(point, reach) {
  const found = [];
  for (const obj of [...columns, ...beams]) {
    for (let i = 0; i < obj.cells; i++) {
      const p = cellPoint(obj, i), d = Math.hypot(p.x - point.x, p.y - point.y);
      if (d < reach && !fires.some((f) => f.obj === obj && f.cell === i)) found.push({ obj, cell: i, d });
    }
  }
  return found.sort((a, b) => a.d - b.d);
}
function ignite(obj, point, gen, root = { n: 0 }) {
  let cell = 0, best = Infinity;
  for (let i = 0; i < obj.cells; i++) {
    const p = cellPoint(obj, i), d = Math.hypot(p.x - point.x, p.y - point.y);
    if (d < best) { best = d; cell = i; }
  }
  if (root.n >= FIRE_MAX || fires.some((f) => f.obj === obj && f.cell === cell)) return;
  root.n += 1; // root: 한 번 쏜 촛불에서 나온 불의 수
  fires.push({ obj, cell, gen, age: 0, x: point.x, y: point.y, root });
}
function updateFires() {
  for (const f of [...fires]) {
    if (!columns.includes(f.obj) && !beams.includes(f.obj)) { // 블록이 쪼개졌으면 그 자리의 조각으로 옮겨 붙는다
      const t = cellsNear(f, 40)[0];
      if (!t) { fires.splice(fires.indexOf(f), 1); continue; }
      f.obj = t.obj; f.cell = t.cell;
    }
    Object.assign(f, cellPoint(f.obj, f.cell));
    f.age += 1;
    if (f.age === FIRE_SPREAD && f.gen < FIRE_GEN) {
      for (const t of cellsNear(f, FIRE_REACH)) { // 가까운 칸부터, 촛불 하나에 불은 모두 FIRE_MAX개까지
        if (f.root.n >= FIRE_MAX) break;
        f.root.n += 1;
        fires.push({ obj: t.obj, cell: t.cell, gen: f.gen + 1, age: 0, x: f.x, y: f.y, root: f.root });
      }
    }
    if (f.age >= FIRE_BURN) {
      fires.splice(fires.indexOf(f), 1);
      if (f.obj.cells === 1) toRemove.add(f.obj);
      else { f.obj.dead.add(f.cell); toSplit.add(f.obj); }
    }
  }
}

let GROW_MASS = 40; // 처음 20(4배)에서 올림
function grow(bird) {
  Matter.Body.scale(bird.body, 2, 2);
  Matter.Body.setMass(bird.body, GROW_MASS);
}

const SHOUT_BREAK = 76, SHOUT_PUSH = 225; // 밀리는 거리 260 -> 225
// 이 거리 안은 부서지고 / 밀려난다 (75 / 160은 약해서 키움, 부서지는 거리는 120 -> 108 -> 76으로 줄임)
const SHOUT_NEAR = 40; // 몸(반지름 24)에 닿았거나 거의 닿은 블록은 가운데가 멀어도 부서진다
// point에서 reach 안에 겉면이 들어오는 칸들 (가운데가 아니라 칸의 네모까지의 거리로 본다)
function cellsTouching(obj, point, reach) {
  const b = obj.body, cos = Math.cos(b.angle), sin = Math.sin(b.angle), cw = obj.length / obj.cells;
  const dx = point.x - b.position.x, dy = point.y - b.position.y;
  const px = dx * cos + dy * sin, py = -dx * sin + dy * cos; // 블록 기준 좌표
  const found = [];
  for (let i = 0; i < obj.cells; i++) {
    const lx = (i + 0.5) * cw - obj.length / 2;
    const ox = Math.max(0, Math.abs(px - lx) - cw / 2), oy = Math.max(0, Math.abs(py) - obj.height / 2);
    if (Math.hypot(ox, oy) < reach) found.push(i);
  }
  return found;
}
// 큰 블록은 가운데가 멀어서 바로 옆인데도 안 부서지던 것을 막는다 (외침, 깃발 휘두르기)
function breakTouching(obj, point) {
  for (const i of cellsTouching(obj, point, SHOUT_NEAR)) {
    if (obj.cells === 1) toRemove.add(obj);
    else { obj.dead.add(i); toSplit.add(obj); }
  }
}
function shout(bird) {
  const c = bird.body.position;
  effects.push({ kind: 'shout', x: c.x, y: c.y, age: 0, life: 29 });
  for (const obj of [...columns, ...beams, ...birds]) {
    if (obj === bird) continue;
    const dx = obj.body.position.x - c.x, dy = obj.body.position.y - c.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d > SHOUT_PUSH + 200) continue;
    if (obj.body.label === 'wood') {
      damage(obj, c, SHOUT_BREAK, false); // 캡처는 거리 안의 칸만
      breakTouching(obj, c);
    }
    if (!toRemove.has(obj)) {
      const push = 13 * Math.max(0, 1 - d / SHOUT_PUSH); // 22 -> 19 -> 13
      Matter.Body.setVelocity(obj.body, {
        x: obj.body.velocity.x + dx / d * push,
        y: obj.body.velocity.y + dy / d * push,
      });
    }
  }
  toRemove.add(bird);
}

const birdEnd = (bird) => (bird.hitTick === undefined ? bird.launchTick + 600 : bird.hitTick + 240);

// ---- 한 스텝 (원본 메인 루프의 갱신 부분) ----
const STEP = 1000 / 60;

function tick() {
  if (screen === 'title' || screen === 'intro') return;
  if (gameState === 1 || gameState === 2) return; // 원본은 일시정지 중에도 물리가 돌았음
  Matter.Engine.update(engine, STEP);
  tickCount += 1;
  for (const bird of [...birds]) autoAbility(bird);
  updateFires();
  for (const fx of effects) { fx.age += 1; if (fx.kind === 'swing' && fx.age === 13) sweep(fx); }
  effects = effects.filter((fx) => fx.age < fx.life);
  for (const obj of toRemove) {
    const p = obj.body.position;
    if (obj.cells > 1) { // 캡처 전체가 부서지는 경우도 칸마다 조각으로
      for (let i = 0; i < obj.cells; i++) obj.dead.add(i);
      toSplit.add(obj);
      continue;
    }
    if (obj.body.label === 'wood') effects.push({ kind: 'dust', x: p.x, y: p.y, age: 0, life: 18 });
    removeObject(obj);
  }
  for (const obj of toSplit) if (beams.includes(obj)) split(obj);
  toSplit.clear();
  toRemove.clear();
  // 날아간 사람은 처음 부딪히고 4초 뒤(안 부딪혀도 발사 10초 뒤) 사라진다
  for (const bird of [...birds]) if (tickCount > birdEnd(bird)) removeObject(bird);
  for (const sh of shards) sh.age += 1;
  clearShards(false);
  // 화면 밖으로 나가거나 낭떠러지로 떨어진 것 제거
  for (const obj of [...birds, ...columns, ...beams]) {
    const p = obj.body.position, box = obj.body.bounds;
    // 바닥은 화면 오른쪽 끝(1200)보다 80 더 이어져 있어서, 밀려난 블록이 화면 밖 바닥에 남아 파괴율에 잡히던 것을 막는다:
    // 옆으로 완전히 안 보이게 된 것은 바로 없앤다
    if (p.y > 800 || box.min.x > 1200 || box.max.x < 0) removeObject(obj);
  }
  // 궤적
  counter += 1;
  if (counter >= 3 && performance.now() - t1 < 5000) {
    for (const bird of birds) if (bird.hitTick === undefined) birdPath.push({ x: bird.body.position.x, y: bird.body.position.y, tick: tickCount });
    counter = 0;
  }
  // 클리어 / 실패 판정.
  // 성공 기준을 넘겨도 바로 끝내지 않고, 날아간 사람과 블록·조각이 다 멈출 때까지 기다린다 (길어도 CLEAR_WAIT 틱)
  if (gameState !== 0) return;
  // 사람이 남아 있으면 기준을 넘겨도 계속 쏠 수 있다. 다 부쉈을(100%) 때만 사람이 남아도 끝낸다
  const rate = destructionRate(), out = shotsLeft() === 0;
  const pass = rate >= 1 || (rate >= STARS[0] && out);
  if (!pass && !out) return;
  if (clearTick === null) clearTick = tickCount;
  const still = shards.length === 0 && fires.length === 0 && !effects.some((fx) => fx.kind === 'swing') && [...birds, ...columns, ...beams].every((o) => o.body.speed < 0.3);
  if (!still) stillTick = null;
  else if (stillTick === null) stillTick = tickCount;
  const settled = still && tickCount - stillTick > 60; // 다 멈추고도 1초 더 본 뒤에 판정
  const late = performance.now() - t2 > 6000;          // 계속 구르는 것이 있어도 마지막 발사 6초 뒤에는 끊는다 (8초에서 줄임)
  if (pass) {
    // 마지막 사람을 쏜 직후에는 아직 날아가는 중이므로, 시간으로 끊는 것은 6초 뒤부터 (100%면 CLEAR_WAIT만)
    if (settled || (tickCount - clearTick > CLEAR_WAIT && (rate >= 1 || late))) {
      if (lastLevel()) startEnding(); // META가 무너지면 성공 창 없이 바로 엔딩
      else gameState = 4;
    }
  } else if (settled || late) gameState = 3; // 실패도 다 멈추면 바로 (전에는 무조건 8초를 기다렸다)
}

// ---- 그리기 (서울 픽셀 아트. 규칙은 docs/DESIGN.md) ----
const INK = '#2b2140';    // 픽셀 아트 외곽선 색
const CREAM = '#fff4dc';  // 창·버튼 바탕
const ROPE = '#c08860', ROPE_EDGE = '#906048'; // 새총 그림에 묶인 끈과 같은 색 (밝은 면, 어두운 가장자리)
const rope = (x1, y1, x2, y2) => { line(x1, y1, x2, y2, 7, ROPE_EDGE); line(x1, y1, x2, y2, 3, ROPE); };
const SPRITE = 'assets/seoul/sprites/';
const CAST = 'assets/cast/';
// 사람 7명. 번호는 level.cast 에서 쓴다. size: 날아가는 그림 크기 배율 (깃발·촛불이 자리를 차지하는 그림은 조금 크게)
const PEOPLE = [
  { name: '20대 여자', idle: `${SPRITE}woman-20s-idle.webp`, flight: `${SPRITE}woman-20s-flight.webp`, portrait: `${SPRITE}portrait-woman-20s.webp`, ability: 'split', skill: '분열', help: '날아가다가 셋으로 갈라진다', size: 1 },
  { name: '40대 남자', idle: `${SPRITE}man-40s-idle.webp`, flight: `${SPRITE}man-40s-flight.webp`, portrait: `${SPRITE}portrait-man-40s.webp`, ability: 'shout', skill: '외침', help: '부딪힌 뒤 소리를 질러 주변을 부수고 밀어낸다', size: 1 },
  { name: '70대 할아버지', idle: `${SPRITE}grandfather-70s-idle.webp`, flight: `${SPRITE}grandfather-70s-flight.webp`, portrait: `${SPRITE}portrait-grandfather-70s.webp`, ability: 'grow', skill: '무거워짐', help: '날아가다가 몸이 두 배로 커져 무겁게 내리찍는다', size: 1 },
  { name: '20대 남자', idle: `${CAST}sprites/man-20s-idle.webp`, flight: `${CAST}sprites/man-20s-flight.webp`, portrait: `${CAST}portraits/man-20s.webp`, ability: 'dash', skill: '돌진', help: '날아가다가 앞으로 빠르게 치고 나간다', size: 1 },
  { name: '10대 여자', idle: `${CAST}sprites/girl-teens-idle.webp`, flight: `${CAST}sprites/girl-teens-flight.webp`, portrait: `${CAST}portraits/girl-teens.webp`, ability: 'pierce', skill: '관통', help: '블록 4개까지 뚫고 지나간다', size: 1 },
  { name: '태극기 든 할아버지', idle: `${CAST}sprites/elderly-rally-participant-idle.webp`, flight: `${CAST}sprites/elderly-rally-participant-flight.webp`, portrait: `${CAST}portraits/elderly-rally-participant.webp`, ability: 'swing', skill: '깃발 휘두르기', help: '부딪힌 뒤 깃발을 휘둘러 주변을 부수고 밀어낸다', size: 1 },
  { name: '촛불 든 시민', idle: `${CAST}sprites/candlelight-idle.webp`, flight: `${CAST}sprites/candlelight-flight.webp`, portrait: `${CAST}portraits/candlelight-participant.webp`, ability: 'fire', skill: '촛불 번짐', help: '닿은 댓글에 불이 붙어 옆으로 번진다', size: 1 },
];
const PATH_LIFE = 240;
const SHOUT_CHAR = [3, 4, 4, 5, 6, 6];            // assets/shockwave/animation.json 의 timeline
const SHOUT_END_MS = [60, 130, 200, 280, 370, 480];
const frameFile = (kind, n) => `assets/shockwave/frames/${kind}/0${n}.webp`;
const fxFile = (kind, n) => `assets/fx/frames/${kind}/0${n}.webp`; // flag-swing, wind-arc, flame (assets/fx/animation.json)
const SWING_END_MS = [120, 210, 270, 340, 430, 570];

// 처음 쓸 때 끊기지 않게 미리 불러 둔다
for (const who of PEOPLE) { img(who.idle); img(who.flight); img(who.portrait); }
img(`${SPRITE}debris-dust.webp`);
for (let n = 1; n <= 6; n++) {
  img(frameFile('character', n)); img(frameFile('wave', n));
  img(fxFile('flag-swing', n)); img(fxFile('wind-arc', n)); img(fxFile('flame', n));
}

// 그림을 가운데 기준으로, 너비 w에 맞춰 그린다
function sprite(path, x, y, w, angle = 0) {
  const im = img(path);
  if (!im.complete || !im.naturalWidth) return;
  const [sx, sy, sw, sh] = srcRect(im);
  const h = w * sh / sw;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.drawImage(im, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  ctx.restore();
}

// 512x512 칸이 가로로 이어진 시트에서 i번째 칸을, 가운데를 (x, y)에 맞춰 그린다
function sheetFrame(path, i, x, y, size, angle = 0) {
  const im = img(path);
  if (!im.complete || !im.naturalWidth) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.drawImage(im, i * 512, 0, 512, 512, -size / 2, -size / 2, size, size);
  ctx.restore();
}
const PIERCE_IMPACT = 'assets/pierce/wall-break-impact-sheet.webp'; // 6칸, 뚫는 순간
const PIERCE_TAIL = 'assets/pierce/speed-tail-sheet.webp';         // 4칸, 날아가는 꼬리 (반복)
img(PIERCE_IMPACT); img(PIERCE_TAIL);

// 그림을 [x, y, w, h] 칸에 채워 그린다
function spriteIn(path, [x, y, w, h]) {
  const im = img(path);
  if (im.complete && im.naturalWidth) ctx.drawImage(im, ...srcRect(im), x, y, w, h);
}

// 버튼: 누르고 있는 동안 살짝 내려가고 어두워진다 (실제 동작은 손을 뗄 때)
const pressing = (rect) => pointerDown && !mousePressed && !fade && inRect(mouse, ...rect);
// 마우스를 올리면 살짝 떠오르며 밝아진다 (손가락 터치에는 없음)
const hovering = (rect) => mouseOver && !pointerDown && !mousePressed && !fade && inRect(mouse, ...rect);
// 버튼 상태에 따라 얼마나 내려 그리고(높이 대비) 어떤 밝기로 그릴지
const btnLook = (rect) => pressing(rect) ? [0.05, 'brightness(0.86)'] : hovering(rect) ? [-0.04, 'brightness(1.1)'] : null;
function btn(path, rect, live = true) {
  const look = live && btnLook(rect);
  if (!look) { spriteIn(path, rect); return; }
  ctx.save();
  ctx.translate(0, rect[3] * look[0]);
  ctx.filter = look[1]; // 필터를 모르는 브라우저에서는 움직이기만 한다
  spriteIn(path, rect);
  ctx.restore();
}

function line(x1, y1, x2, y2, w, color) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.stroke();
}

// 날아가는 사람. r: 물리 반지름
function drawFlying(x, y, type, angle = 0, r = 24) {
  // 그림의 긴 쪽을 반지름의 3.6배에 맞춘다 (세로로 긴 그림도 같은 덩치로 보이게)
  const who = PEOPLE[type], im = img(who.flight);
  if (!im.complete || !im.naturalWidth) return;
  const [, , sw, sh] = srcRect(im);
  sprite(who.flight, x, y, r * 3.6 * who.size * Math.min(1, sw / sh), angle);
}

// outline: 배경 위에 바로 쓰는 글자는 흰 글자 + 진한 테두리
function text(str, x, y, size, color = INK, align = 'left', outline = false, weight = 900) {
  ctx.font = `${weight} ${size}px 'Noto Sans KR', sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  if (outline) {
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

// 픽셀 아트 창: 일시정지 버튼 그림과 같은 생김새 (계단 모서리, 진한 초록 테두리, 왼쪽 위 밝은 면, 오른쪽 아래 그늘)
const PANEL_EDGE = '#1f3b26', PANEL_LIGHT = '#fff9e8', PANEL_SHADE = '#c9cfa0';
function panel(x, y, w, h) {
  const u = 4; // 픽셀 한 칸
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  // 모서리를 두 계단 깎은 모양: 안쪽으로 d만큼 줄인 판을 그린다
  const plate = (d, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x + d + 2 * u, y + d, w - 2 * d - 4 * u, h - 2 * d);
    ctx.fillRect(x + d + u, y + d + u, w - 2 * d - 2 * u, h - 2 * d - 2 * u);
    ctx.fillRect(x + d, y + d + 2 * u, w - 2 * d, h - 2 * d - 4 * u);
  };
  plate(0, PANEL_EDGE);
  plate(u, PANEL_SHADE);
  ctx.save(); // 그늘은 오른쪽 아래에만 남기고, 나머지는 밝은 면과 바탕으로 덮는다
  ctx.beginPath(); ctx.rect(x, y, w - 2 * u, h - 2 * u); ctx.clip();
  plate(u, PANEL_LIGHT);
  ctx.restore();
  plate(2 * u, CREAM);
}

function stars() {
  const r = destructionRate();
  return STARS.filter((need) => r >= need).length;
}

// 새총 줄이 걸리는 두 갈래 끝
const FORK_L = [127, 432], FORK_R = [169, 432];

// ---- 첫 화면, 도입 글 ----
// 도입 글: 네 장, 누를 때마다 다음 장 (사용자가 확정한 글).
// 줄바꿈은 한 줄에 안 들어갈 때만, 뜻이 끊기는 곳에서 손으로 넣었다. 문장이 끝난 줄 다음은 조금 더 띈다
const INTRO = [
  `영국 킹스칼리지 대학에서 전 세계 28개국의 갈등을 조사한 바에 따르면,
한국은 갈등 정도에서 *세계 1위*다.
세대갈등 세계 1위, 정당갈등 세계 1위, 남녀갈등 세계 1위, 학력갈등 세계 1위.
서울대학교 사회발전연구소에서 52개국을 대상으로 '관용성 평가'를 실시했을 때,
한국은 *52개국 중 52위*를 차지했다.`,
  `왜 우리는 서로 사랑하지 못하고 늘 다른 집단을 혐오해야 할까.
결국 그 혐오는 나를 갉아먹는다는 점에서 *나를 향한 혐오*다.
이 문제는 개인의 문제만으로 보기 어렵다.
앞서 본 무시무시한 혐오 지표가 한국인의 유전자따위에 새겨진 것이 아니라는 것은
우리 모두가 알지 않나.`,
  `그렇다면 이 병은 어디에서 깊어지는가. 우리가 매일 들여다보는 화면 속이다.
분노는 사람을 가장 오래 붙잡는다. 2018년 페이스북 내부 보고서에는
*"우리 알고리즘은 분열에 끌리는 인간 뇌의 성질을 이용한다"*고 적혀 있었다.
우리가 서로를 미워하는 동안 누군가는 돈을 번다.
물론 SNS는 전 세계가 쓴다. 하지만 이미 지쳐 있던 사회에서
그 알고리즘은 훨씬 큰 힘을 발휘한다.`,
  `그러니 이번에는 서로가 아니라,
혐오 자체와 혐오를 키우는 구조를 향해 화를 내 보자.\n\n*사랑이 혐오를 이기는 세상이 오기를*`,
];
let introPage = 0;
let INTRO_BOX = [200, 186, 800, 284]; // 그릴 때 장마다 글 길이에 맞춰 다시 정한다
// 문단을 (y0 ~ y1) 사이 가운데에 쓴다. gap: 줄 간격. *별표 사이*는 강조색으로 쓴다.
// 글에 넣은 줄바꿈은 그대로 지키고, 그래도 width를 넘는 줄만 낱말 사이에서 자동으로 넘긴다 (낱말 중간에서는 끊지 않는다)
const ACCENT = '#e0457b';
function paragraph(str, cx, top, width, size, gap, dry = false) { // dry: 그리지 않고 높이만 잰다
  ctx.font = `700 ${size}px 'Noto Sans KR', sans-serif`;
  const wide = (t) => ctx.measureText(t.replaceAll('*', '')).width;
  const rows = []; // [글, 글에 넣은 줄의 마지막 줄이면서 문장이 끝나는가]
  for (const line of str.split('\n')) {
    let cur = '';
    const push = (last) => {
      const open = cur.split('*').length % 2 === 0; // 강조가 줄을 넘어가면 닫았다가 다음 줄에서 다시 연다
      rows.push([open ? cur + '*' : cur, last && /[.?!]\*?$/.test(cur)]);
      cur = open ? '*' : '';
    };
    // 넘치는 줄은 줄 길이가 비슷하게 나눈다 (마지막 줄에 낱말 하나만 남지 않게)
    const target = wide(line) / Math.ceil(wide(line) / width);
    for (const word of line.split(' ')) {
      const next = cur && cur !== '*' ? cur + ' ' + word : cur + word;
      if (cur && cur !== '*' && (wide(next) > width || wide(cur) >= target)) { push(false); cur += word; }
      else cur = next;
    }
    push(true);
  }
  const extra = gap * 0.28;
  const height = rows.length * gap + (rows.filter((r) => r[1]).length - 1) * extra - (gap - size); // 마지막 줄 아래의 줄 간격은 뺀다
  if (dry) return height;
  let y = top;
  for (const [ln, end] of rows) {
    const parts = ln.split('*'); // 홀수 번째 조각이 강조
    let x = cx - wide(ln) / 2;
    parts.forEach((part, n) => {
      text(part, x, y, size, n % 2 ? ACCENT : INK, 'left', false, 700);
      x += ctx.measureText(part).width;
    });
    y += gap + (end ? extra : 0);
  }
  return height;
}
// 제목 글자를 픽셀 아트처럼: 작게 그린 글자를 흑백으로 딱 끊고(계단 가장자리), 테두리 한 칸을 두른 뒤 크게 늘려 그린다.
// size: 화면에서의 글자 크기, dot: 픽셀 한 칸의 크기. 한 번 만든 그림은 다시 쓴다
const pixelWords = {};
function pixelWord(str, size, dot) {
  const key = str + size + '/' + dot;
  if (pixelWords[key]) return pixelWords[key];
  const small = size / dot, pad = 3;
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  const font = `900 ${small}px 'Noto Sans KR', sans-serif`;
  x.font = font;
  // 글자마다 정수 자리에서 시작하게 따로 그린다 (같은 글자가 자리에 따라 다르게 끊기지 않게: 두 A의 가운데 구멍)
  const steps = [...str].map((ch) => Math.round(x.measureText(ch).width));
  c.width = steps.reduce((a, b) => a + b, 0) + pad * 2;
  c.height = Math.ceil(small * 1.3) + pad * 2 + 1;
  x.font = font; x.textBaseline = 'top'; x.fillStyle = '#fff';
  let at = pad;
  [...str].forEach((ch, n) => { x.fillText(ch, at, pad); at += steps[n]; });
  const src = x.getImageData(0, 0, c.width, c.height), out = x.createImageData(c.width, c.height);
  const on = (i, k) => i >= 0 && k >= 0 && i < c.width && k < c.height && src.data[(k * c.width + i) * 4 + 3] > 120;
  const put = (i, k, [r, g, b]) => out.data.set([r, g, b, 255], (k * c.width + i) * 4);
  for (let k = 0; k < c.height; k++) for (let i = 0; i < c.width; i++) {
    if (on(i, k)) { put(i, k, [255, 244, 220]); continue; } // 글자: 크림색
    let edge = on(i, k - 2); // 아래로 한 칸 더 내려 그림자 겸 테두리
    for (let b = -1; b <= 1 && !edge; b++) for (let a = -1; a <= 1; a++) if (on(i + a, k + b)) { edge = true; break; }
    if (edge) put(i, k, [43, 33, 64]); // 테두리: 외곽선 색
  }
  x.putImageData(out, 0, 0);
  return (pixelWords[key] = c);
}
function bigTitle(str, y, size, dot) {
  const im = pixelWord(str, size, dot);
  ctx.imageSmoothingEnabled = false; // 늘려도 뭉개지지 않게
  ctx.drawImage(im, Math.round(600 - im.width * dot / 2), y, im.width * dot, im.height * dot);
  ctx.imageSmoothingEnabled = true;
}
function drawTitle() {
  spriteIn('assets/seoul/backgrounds/hangang.webp', [0, 0, 1200, 675]);
  for (let x = 0; x < 1200; x += 300) spriteIn(`${SPRITE}platform-hangang.webp`, [x, 540, 300, 148]);
  // 갈등하는 사람들끼리 붙어 서서 마주 본다 (키 110, 발이 540에 닿게): 남녀 / 세대 / 정치
  // [사람 번호, x, 왼쪽을 보는가]. 그림은 모두 오른쪽을 보고 있어 왼쪽을 볼 사람은 뒤집는다
  for (const [id, x, left] of [[3, 255, false], [0, 340, true], [4, 510, false], [1, 600, true], [2, 685, true], [6, 860, false], [5, 945, true]]) {
    const path = PEOPLE[id].idle, im = img(path);
    if (!im.complete || !im.naturalWidth) continue;
    const [sx, sy, sw, sh] = srcRect(im), w = 110 * sw / sh;
    ctx.save();
    ctx.translate(x, 485);
    if (left) ctx.scale(-1, 1);
    ctx.drawImage(im, sx, sy, sw, sh, -w / 2, -55, w, 110);
    ctx.restore();
  }
  bigTitle('앵그리휴먼', 56, 112, 4);
  bigTitle('ANGRY HUMANS', 208, 44, 4);
  btn(`${SPRITE}play.webp`, BTN.start, screen === 'title');
  if (screen === 'intro') {
    const now = performance.now(), show = Math.min(1, (now - introStart) / 350); // 창이 서서히 나타난다
    ctx.globalAlpha = show;
    ctx.fillStyle = 'rgba(43,33,64,0.6)';
    ctx.fillRect(0, 0, 1200, 675);
    // 창 높이는 가장 긴 장에 맞춰 통일한다: 그 장에서 위 여백 = 쪽 번호 아래 여백 (PAD), 글과 쪽 번호 사이는 GAP.
    // 더 짧은 장의 글은 글 자리의 가운데에 둔다
    const PAD = 28, GAP = 18, NUM = 16;
    const textH = Math.max(...INTRO.map((page) => paragraph(page, 600, 0, 720, 20, 30, true)));
    const pageH = paragraph(INTRO[introPage], 600, 0, 720, 20, 30, true);
    const boxH = PAD + textH + GAP + NUM + PAD, boxY = Math.round(338 - boxH / 2);
    INTRO_BOX = [200, boxY, 800, boxH];
    const numY = boxY + PAD + textH + GAP;
    BTN.introBack[1] = BTN.introNext[1] = numY + NUM / 2 - 22; // 버튼은 쪽 번호와 같은 높이에
    panel(...INTRO_BOX);
    ctx.globalAlpha = show * Math.min(1, (now - pageStart) / 250); // 장을 넘기면 글이 서서히 바뀐다
    paragraph(INTRO[introPage], 600, boxY + PAD + (textH - pageH) / 2, 720, 20, 30);
    ctx.globalAlpha = show;
    text((introPage + 1) + ' / ' + INTRO.length, 600, numY, NUM, '#5b4d6e', 'center', false, 700);
    // 이전 버튼은 다음 버튼 그림을 좌우로 뒤집어 쓴다
    const [bx, by, bw, bh] = BTN.introBack;
    const backLook = btnLook(BTN.introBack);
    ctx.save();
    ctx.translate(bx + bw, by + (backLook ? bh * backLook[0] : 0));
    ctx.scale(-1, 1);
    if (backLook) ctx.filter = backLook[1];
    spriteIn(`${SPRITE}next.webp`, [0, 0, bw, bh]);
    ctx.restore();
    // 마지막 장에서는 다음 대신 시작(플레이) 버튼
    btn(introPage === INTRO.length - 1 ? `${SPRITE}play.webp` : `${SPRITE}next.webp`, BTN.introNext);
    ctx.globalAlpha = 1;
  }
}

// ---- 엔딩: 게임 화면이 줄어들어 인스타그램 게시글 하나가 된다 ----
const END_HOLD = 2600, END_ZOOM = 3200, END_QUESTION = 7000, END_CLICK = 9400; // ms
const TOGETHER = 'assets/cast/together.webp'; // 엔딩: 무너진 자리에 일곱 사람이 어깨동무하고 웃는다
img(TOGETHER);
const POST = [487, 104, 470, 470 * 675 / 1200]; // 게시글 사진 자리 (게임 화면과 같은 비율)
const IG_TEXT = '#f5f5f5', IG_GRAY = '#a8a8a8', IG_LINE = '#262626';
const END_QUESTION_TEXT = '우리는 혐오의 굴레에서 벗어날 수 있을까?'; // 엔딩 질문 (사용자가 정함)
// 게시글 글 (caption은 사용자가 정함. 계정명, 시간, 좋아요 수는 아직 초안)
const IG_POST = { user: 'angry.humans', time: '방금', likes: '좋아요 1,204개', caption: '다 깼당ㅎㅎ' };
function igIcon(kind, x, y) { // 24x24 선 아이콘
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = IG_TEXT; ctx.fillStyle = IG_TEXT;
  ctx.beginPath();
  if (kind === 'home') { ctx.moveTo(3, 11); ctx.lineTo(12, 3); ctx.lineTo(21, 11); ctx.lineTo(21, 21); ctx.lineTo(15, 21); ctx.lineTo(15, 14); ctx.lineTo(9, 14); ctx.lineTo(9, 21); ctx.lineTo(3, 21); ctx.closePath(); }
  else if (kind === 'search') { ctx.arc(10.5, 10.5, 7.5, 0, 7); ctx.moveTo(16, 16); ctx.lineTo(21.5, 21.5); }
  else if (kind === 'explore') { ctx.arc(12, 12, 10, 0, 7); ctx.moveTo(16.5, 7.5); ctx.lineTo(13.5, 13.5); ctx.lineTo(7.5, 16.5); ctx.lineTo(10.5, 10.5); ctx.closePath(); }
  else if (kind === 'reels') { ctx.roundRect(2.5, 2.5, 19, 19, 5); ctx.moveTo(2.5, 8); ctx.lineTo(21.5, 8); ctx.moveTo(8, 2.5); ctx.lineTo(11, 8); ctx.moveTo(14, 2.5); ctx.lineTo(17, 8); ctx.moveTo(10, 11.5); ctx.lineTo(15.5, 14.5); ctx.lineTo(10, 17.5); ctx.closePath(); }
  else if (kind === 'share') { ctx.moveTo(22, 3); ctx.lineTo(2, 3); ctx.lineTo(9.5, 10.5); ctx.lineTo(12, 21); ctx.closePath(); ctx.moveTo(22, 3); ctx.lineTo(9.5, 10.5); }
  else if (kind === 'heart') { ctx.moveTo(12, 21); ctx.bezierCurveTo(-4, 11, 4, -1, 12, 6.5); ctx.bezierCurveTo(20, -1, 28, 11, 12, 21); }
  else if (kind === 'comment') { ctx.arc(12, 11.5, 9.5, 0.9, 0.9 + Math.PI * 1.75); ctx.lineTo(21, 21.5); ctx.closePath(); }
  else if (kind === 'create') { ctx.roundRect(2.5, 2.5, 19, 19, 5); ctx.moveTo(12, 7.5); ctx.lineTo(12, 16.5); ctx.moveTo(7.5, 12); ctx.lineTo(16.5, 12); }
  else if (kind === 'bookmark') { ctx.moveTo(4, 3); ctx.lineTo(20, 3); ctx.lineTo(20, 21); ctx.lineTo(12, 14); ctx.lineTo(4, 21); ctx.closePath(); }
  else if (kind === 'profile') { ctx.arc(12, 12, 10, 0, 7); }
  ctx.stroke();
  ctx.restore();
}
function igText(str, x, y, size, color = IG_TEXT, weight = 400, align = 'left') {
  ctx.font = `${weight} ${size}px -apple-system, 'Segoe UI', 'Noto Sans KR', sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  return ctx.measureText(str).width;
}
function drawInstagram() {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1200, 675);
  // 왼쪽 메뉴
  ctx.fillStyle = IG_LINE;
  ctx.fillRect(244, 0, 1, 675);
  const mark = img('assets/instagram-wordmark.svg');
  if (mark.complete && mark.naturalWidth) {
    ctx.save(); ctx.filter = 'invert(1)'; // 어두운 화면에서는 흰 글자
    ctx.drawImage(mark, 24, 30, 103, 103 * mark.naturalHeight / mark.naturalWidth);
    ctx.restore();
  }
  [['home', '홈'], ['search', '검색'], ['explore', '탐색 탭'], ['reels', '릴스'], ['share', '메시지'], ['heart', '알림'], ['create', '만들기'], ['profile', '프로필']].forEach(([kind, label], i) => {
    igIcon(kind, 24, 100 + i * 56);
    igText(label, 64, 112 + i * 56, 16, IG_TEXT, i === 0 ? 700 : 400);
  });
  // 게시글
  const [x, y, w, h] = POST;
  const ring = ctx.createLinearGradient(x, y - 14, x + 32, y - 46); // 프로필 사진 둘레의 스토리 고리
  ring.addColorStop(0, '#feda75'); ring.addColorStop(0.5, '#d62976'); ring.addColorStop(1, '#4f5bd5');
  ctx.beginPath(); ctx.arc(x + 16, y - 30, 16, 0, 7); ctx.fillStyle = ring; ctx.fill();
  ctx.beginPath(); ctx.arc(x + 16, y - 30, 14, 0, 7); ctx.fillStyle = '#000'; ctx.fill();
  spriteIn(PEOPLE[0].portrait, [x + 5, y - 41, 22, 22]);
  const uw = igText(IG_POST.user, x + 42, y - 30, 14, IG_TEXT, 700);
  igText(' • ' + IG_POST.time, x + 42 + uw, y - 30, 14, IG_GRAY);
  igText('···', x + w, y - 30, 16, IG_TEXT, 700, 'right');
  ctx.fillStyle = '#121212';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = IG_LINE; ctx.lineWidth = 1;
  ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
  const below = y + h;
  igIcon('heart', x, below + 12); igIcon('comment', x + 40, below + 12); igIcon('share', x + 80, below + 12); igIcon('bookmark', x + w - 24, below + 12);
  igText(IG_POST.likes, x, below + 58, 14, IG_TEXT, 700);
  const cw = igText(IG_POST.user, x, below + 82, 14, IG_TEXT, 700);
  igText(' ' + IG_POST.caption, x + cw, below + 82, 14);
  igText('댓글 달기...', x, below + 108, 14, IG_GRAY);
  ctx.fillStyle = IG_LINE;
  ctx.fillRect(x, below + 130, w, 1);
}
img('assets/instagram-wordmark.svg');

function draw() {
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
  if (screen === 'title' || screen === 'intro') { drawTitle(); return; }
  const endMs = performance.now() - endStart;
  if (screen === 'ending') { // 인스타그램 화면을 먼저 깔고, 그 위에서 게임 화면을 게시글 사진 자리로 줄인다
    drawInstagram();
    let k = Math.min(1, Math.max(0, (endMs - END_HOLD) / END_ZOOM));
    k = k * k * (3 - 2 * k); // 천천히 시작해 천천히 멈춤
    ctx.save();
    ctx.translate(POST[0] * k, POST[1] * k);
    ctx.scale(1 + (POST[2] / 1200 - 1) * k, 1 + (POST[2] / 1200 - 1) * k);
    ctx.beginPath(); ctx.rect(0, 0, 1200, 675); ctx.clip();
  }
  spriteIn(`assets/seoul/backgrounds/${level.bg}.webp`, [0, 0, 1200, 675]);
  for (const [x1, x2] of PLATFORMS) {
    for (let x = x1; x < x2; x += 300) spriteIn(`${SPRITE}platform-${level.bg}.webp`, [x, 540, 300, 148]);
  }
  // 경로 점은 3초 뒤부터 흐려져 4초에 사라진다
  birdPath = birdPath.filter((p) => tickCount - p.tick < PATH_LIFE);
  for (const p of birdPath) {
    ctx.globalAlpha = Math.min(1, (PATH_LIFE - (tickCount - p.tick)) / 60);
    sprite(`${SPRITE}trajectory-dot.webp`, p.x, p.y, 8);
  }
  ctx.globalAlpha = 1;
  // 기다리는 사람 (고르지 않은 사람 중 남은 횟수가 있는 사람)
  // 엔딩에서는 남은 사람을 따로 그리지 않는다 (일곱이 함께 선 그림이 대신한다)
  const waiting = screen === 'ending' ? [] : level.cast.map((who, i) => i).filter((i) => i !== selected && level.shots[i] > 0);
  // 셋까지는 한 줄, 넷부터는 두 줄(뒷줄은 반 칸 어긋나게 조금 위)로 서서 무리를 이룬다
  const rows = waiting.length > 3 ? 2 : 1, per = Math.ceil(waiting.length / rows);
  const gap = Math.min(46, (rows === 2 ? 60 : 76) / Math.max(1, per - 1));
  const spots = waiting.map((i, k) => ({ i, back: rows === 2 && k % 2 === 1, x: (rows === 2 ? 94 : 82) - Math.floor(k / rows) * gap }));
  for (const sp of [...spots.filter((q) => q.back), ...spots.filter((q) => !q.back)]) { // 뒷줄 먼저 그린다
    const path = PEOPLE[level.cast[sp.i]].idle, im = img(path);
    if (!im.complete || !im.naturalWidth) continue;
    const [, , sw, sh] = srcRect(im);
    sprite(path, sp.x - (sp.back ? gap / 2 : 0), sp.back ? 479 : 503, 74 * sw / sh); // 키 74, 앞줄 발이 540에 닿게
  }
  // 새총: 줄 → 새총 → 올라간 사람 순서로 그려, 늘어나는 줄이 새총 뒤에 오게 한다
  const loaded = screen !== 'ending' && level.shots[selected] > 0 && (mousePressed || performance.now() - t1 > 300);
  let seat = null; // 줄이 모이는 곳 = 사람이 앉는 곳
  if (loaded && mousePressed) {
    const s = slingPull();
    const d = Math.min(s.d, ROPE_LENGTH);
    seat = [s.ux * d + sling_x, s.uy * d + sling_y];
  } else if (loaded) {
    seat = [150, 440];
  }
  if (seat) { rope(...FORK_L, ...seat); rope(...FORK_R, ...seat); }
  else rope(...FORK_L, ...FORK_R);
  sprite(`${SPRITE}slingshot-mint.webp`, 148, 479, 66); // 높이 약 123, 발이 540에 닿게
  if (seat) drawFlying(...seat, level.cast[selected]);
  for (const c of columns) c.draw(ctx);
  for (const b of beams) b.draw(ctx);
  for (const sh of shards) { // 조각: 원래 그림의 해당 부분만 잘라 그린다
    const im = sh.im, b = sh.body;
    if (!im.complete || !im.naturalWidth) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (SHARD_LIFE - sh.age) / 20);
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    const nw = im.naturalWidth, nh = im.naturalHeight;
    ctx.drawImage(im, sh.u0 * nw, sh.v0 * nh, (sh.u1 - sh.u0) * nw, (sh.v1 - sh.v0) * nh, -sh.pw / 2, -sh.ph / 2, sh.pw, sh.ph);
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.strokeRect(-sh.pw / 2, -sh.ph / 2, sh.pw, sh.ph);
    ctx.restore();
  }
  for (const bird of birds) {
    const p = bird.body.position, r = bird.body.circleRadius;
    const since = bird.hitTick === undefined ? -1 : tickCount - bird.hitTick;
    ctx.globalAlpha = Math.max(0, Math.min(1, (birdEnd(bird) - tickCount) / 45)); // 사라지기 전 흐려짐
    if (PEOPLE[bird.type].ability === 'shout' && since >= 12) { // 외치기 직전: 숨을 들이쉬는 그림 2장
      sprite(frameFile('character', since < 19 ? 1 : 2), p.x, p.y, 96);
    } else {
      // 부딪히기 전에는 날아가는 방향으로 살짝 기울고, 부딪힌 뒤에는 구르는 대로 돈다
      const v = bird.body.velocity;
      if (PEOPLE[bird.type].ability === 'pierce' && since < 0) { // 관통: 몸 뒤로 끌리는 속도 꼬리
        sheetFrame(PIERCE_TAIL, Math.floor(tickCount / 5) % 4, p.x, p.y, 240, Math.atan2(v.y, v.x));
      }
      if (bird.dashTick !== undefined && since < 0 && tickCount - bird.dashTick < 25) { // 돌진 잔상
        for (let k = 3; k >= 1; k--) {
          ctx.globalAlpha = 0.12 * (4 - k);
          drawFlying(p.x - v.x * k * 1.2, p.y - v.y * k * 1.2, bird.type, Math.atan2(v.y, v.x) * 0.5, r);
        }
        ctx.globalAlpha = Math.max(0, Math.min(1, (birdEnd(bird) - tickCount) / 45));
      }
      drawFlying(p.x, p.y, bird.type, since < 0 ? Math.atan2(v.y, v.x) * 0.5 : bird.body.angle, r);
    }
    ctx.globalAlpha = 1;
  }
  for (const f of fires) { // 불꽃: 6장을 80ms씩 돌려 그린다. 그림의 (256, 370)이 불이 붙은 자리
    const im = img(fxFile('flame', Math.floor((tickCount + f.gen * 3) / 5) % 6 + 1)), k = 0.22; // 불꽃 크기 (0.32 -> 0.26 -> 0.22)
    if (im.complete && im.naturalWidth) ctx.drawImage(im, f.x - 256 * k, f.y - 370 * k + 12, 512 * k, 512 * k);
  }
  for (const fx of effects) {
    if (fx.kind === 'dust') {
      ctx.globalAlpha = 1 - fx.age / fx.life;
      sprite(`${SPRITE}debris-dust.webp`, fx.x, fx.y, 50 + fx.age * 2);
      ctx.globalAlpha = 1;
    } else if (fx.kind === 'pierce') { // 관통: 뚫는 순간, 날아가던 방향으로 터진다
      sheetFrame(PIERCE_IMPACT, Math.min(5, Math.floor(fx.age / 4)), fx.x, fx.y, 200, fx.angle);
    } else if (fx.kind === 'swing') { // 깃발 휘두르기: 할아버지 그림 + 바람 자국
      const ms = fx.age * STEP;
      const i = Math.min(SWING_END_MS.findIndex((end) => ms < end) >>> 0, 5);
      sprite(fxFile('wind-arc', i + 1), fx.x, fx.y, 300);
      sprite(fxFile('flag-swing', i + 1), fx.x, fx.y, 150);
    } else { // 외침: 사람 그림 + 360도 충격파
      const ms = fx.age * STEP;
      const i = Math.min(SHOUT_END_MS.findIndex((end) => ms < end) >>> 0, 5);
      // 에셋의 고리가 얇아서, 퍼지는 굵은 고리를 밑에 한 겹 더 그린다
      const k = fx.age / fx.life;
      for (const [lw, color] of [[16, INK], [9, '#fff']]) {
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, 30 + (SHOUT_PUSH - 30) * k, 0, Math.PI * 2);
        ctx.lineWidth = lw * (1 - k * 0.6);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 1 - k;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      sprite(frameFile('wave', i + 1), fx.x, fx.y, SHOUT_PUSH * 2.4);
      sprite(frameFile('character', SHOUT_CHAR[i]), fx.x, fx.y, 96);
    }
  }
  if (screen === 'ending') {
    ctx.globalAlpha = Math.min(1, endMs / 700); // 일곱 사람이 서서히 나타난 뒤에 화면이 줄어든다
    spriteIn(TOGETHER, [514, 429, 333, 111]); // 키 111 = 게임 속 사람(74)의 1.5배 // 발이 바닥(540)에 닿게
    ctx.globalAlpha = 1;
    ctx.restore();
    const a = Math.min(1, Math.max(0, (endMs - END_QUESTION) / 1500));
    if (a > 0) { // 게시글 아래에 질문이 천천히 떠오른다
      ctx.globalAlpha = a;
      igText(END_QUESTION_TEXT, POST[0] + POST[2] / 2, 560, 22, IG_TEXT, 700, 'center');
      if (endMs > END_CLICK) igText('아무 데나 누르면 처음으로 돌아갑니다', POST[0] + POST[2] / 2, 610, 13, IG_GRAY, 400, 'center');
      ctx.globalAlpha = 1;
    }
    return;
  }
  // 위쪽: 일시정지, 초상화(남은 횟수), 제목, 파괴율
  btn(`${SPRITE}pause.webp`, BTN.pause, gameState === 0);
  btn(`${SPRITE}help.webp`, BTN.help, gameState === 0);
  for (let i = 0; i < level.cast.length; i++) {
    const r = portraitRect(i);
    if (level.shots[i] <= 0) ctx.globalAlpha = 0.35;
    spriteIn(PEOPLE[level.cast[i]].portrait, r);
    ctx.globalAlpha = 1;
    if (i === selected && level.shots[i] > 0) spriteIn(`${SPRITE}selection-outline.webp`, [r[0] - 3, r[1] - 2, r[2] + 6, r[3] + 4]);
    text('×' + level.shots[i], r[0] + r[2] - 2, r[1] + r[3] - 16, 18, '#fff', 'right', true);
  }
  if (level.shots.filter((n) => n > 0).length > 1) { // 고를 사람이 둘 이상일 때만 알려 준다 (문구는 사용자가 고름)
    ctx.font = "700 13px 'Noto Sans KR', sans-serif";
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const last = portraitRect(level.cast.length - 1), mid = (portraitRect(0)[0] + last[0] + last[2]) / 2; // 초상화 줄의 가운데
    ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = INK;
    ctx.strokeText('눌러서 순서 바꾸기', mid, 80);
    ctx.fillStyle = '#fff';
    ctx.fillText('눌러서 순서 바꾸기', mid, 80);
  }
  btn(`${SPRITE}restart.webp`, BTN.restart, gameState === 0);
  const percent = Math.floor(destructionRate() * 100) + '%';
  text(level.title, 600, 20, 24, '#fff', 'center', true);
  text('파괴율 ' + percent, 1176, 20, 24, '#fff', 'right', true);
  // 별 3개: 파괴율이 기준(STARS)을 넘을 때마다 바로 채워진다
  const got = stars();
  for (let i = 0; i < 3; i++) text(i < got ? '★' : '☆', 1176 - (2 - i) * 30, 54, 28, i < got ? '#ffc93c' : '#fff', 'right', true);
  // 오버레이
  if (gameState !== 0) {
    ctx.fillStyle = 'rgba(43,33,64,0.55)';
    ctx.fillRect(0, 0, 1200, 675);
  }
  if (gameState === 2) { // 도움말: 이 레벨에 나오는 사람들의 능력
    const n = level.cast.length, row = Math.min(84, 460 / n), h = 120 + row * n;
    const top = (675 - h) / 2;
    panel(250, top, 700, h);
    text('캐릭터 능력', 600, top + 22, 30, INK, 'center', false, 700);
    level.cast.forEach((id, i) => {
      const who = PEOPLE[id], y = top + 78 + row * i, k = Math.min(1, (row - 8) / 56);
      spriteIn(who.portrait, [290, y, 54 * k, 56 * k]);
      text(who.skill, 366, y + 2, 21, '#e0457b', 'left', false, 700); // 이름은 빼고 능력 이름만
      text(who.help, 366, y + 30, 17, '#5b4d6e', 'left', false, 700);
    });
    text('능력은 쏘고 나면 저절로 나옵니다. 아무 데나 누르면 닫힙니다.', 600, top + h - 36, 16, '#5b4d6e', 'center', false, 700);
  } else if (gameState === 1) {
    btn(`${SPRITE}play.webp`, BTN.resume);
    btn(`${SPRITE}restart.webp`, BTN.pauseReplay);
    btn(`${SPRITE}home.webp`, BTN.home);
  } else if (gameState === 3) {
    panel(350, 130, 500, 410);
    text('실패', 600, 170, 48, INK, 'center');
    text('파괴율 ' + percent + ' (' + STARS[0] * 100 + '% 이상이면 성공)', 600, 270, 22, INK, 'center');
    btn(`${SPRITE}restart.webp`, BTN.failReplay);
  } else if (gameState === 4) {
    panel(350, 100, 500, 470);
    text('성공!', 600, 135, 48, INK, 'center');
    const n = stars();
    text('★'.repeat(n) + '☆'.repeat(3 - n), 600, 210, 80, '#f5a623', 'center');
    text('파괴율 ' + percent, 600, 340, 30, INK, 'center');
    btn(`${SPRITE}restart.webp`, BTN.clearReplay);
    btn(`${SPRITE}next.webp`, BTN.next);
  }
}

// 고정 스텝 루프: 화면 주사율(60/120Hz)과 무관하게 같은 속도
let last = performance.now();
let acc = 0;
// ---- 손 모양 커서 (assets/cursor). 레벨 안(쏘는 화면)은 펴고 쥐는 손, 그 밖은 가리키는 손 ----
// 일시정지, 도움말, 성공과 실패 창은 레벨 밖으로 본다.
// 브라우저 커서는 늘 32픽셀로 고정이라 게임 그림과 점 크기가 안 맞는다. 그래서 숨기고 게임 화면에 직접 그린다
const CURSOR_DOT = 1.5; // 커서 그림의 점 하나 = 게임 좌표 1.5쯤 (화면 픽셀 정수 개로 맞춘다)
const cursorFile = (n) => `assets/cursor/${n}.png`;
for (const n of ['point', 'click', 'open', 'grab']) img(cursorFile(n));
let pointerDown = false, mouseOver = false;
addEventListener('pointerdown', () => { pointerDown = true; });
for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, () => { pointerDown = false; });
canvas.style.cursor = 'none';
for (const type of ['pointermove', 'pointerdown']) canvas.addEventListener(type, (e) => { mouseOver = e.pointerType === 'mouse'; }); // 손가락 터치에는 그리지 않는다
canvas.addEventListener('pointerleave', () => { mouseOver = false; });
function drawCursor() {
  // 레벨 안이라도 누를 수 있는 것(일시정지, 도움말, 다시 하기, 사람 고르기) 위에서는 가리키는 손
  const onButton = [BTN.pause, BTN.help, BTN.restart, ...level.cast.map((id, i) => portraitRect(i))].some((r) => inRect(mouse, ...r));
  const inLevel = screen === 'play' && gameState === 0 && !(onButton && !mousePressed);
  const name = inLevel ? (pointerDown ? 'grab' : 'open') : (pointerDown ? 'click' : 'point');
  const [hx, hy] = inLevel ? [16, 17] : [11, 4]; // 레벨 안은 손 가운데, 밖은 손끝
  const im = img(cursorFile(name));
  if (!mouseOver || !im.complete || !im.naturalWidth) return;
  // 점 하나를 화면 픽셀 정수 개로 맞춰 그린다 (어떤 화면 크기에서도 점 크기가 들쭉날쭉하지 않게)
  const d = Math.max(1, Math.round(CURSOR_DOT * pixelScale));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(im, Math.round(mouse.x * pixelScale) - hx * d, Math.round(mouse.y * pixelScale) - hy * d, 32 * d, 32 * d);
  ctx.imageSmoothingEnabled = true;
}
function frame(now) {
  acc += Math.min(now - last, 250);
  last = now;
  while (acc >= STEP) { tick(); acc -= STEP; }
  draw();
  drawFade();
  drawCursor();
  requestAnimationFrame(frame);
}
// 글꼴이 준비된 뒤에 첫 장면을 그린다 (새로고침 순간 기본 글꼴로 그려졌다가 바뀌는 깜빡임 방지). 길어도 3초만 기다림
const FONT_SAMPLE = '앵그리휴먼 ANGRY HUMANS 챕터 남녀 세대 정치 갈등 META 파괴율 성공 실패 캐릭터 능력 0123456789%()/!?×★☆';
const fontsReady = Promise.race([
  Promise.all([400, 700, 900].map((w) => document.fonts.load(`${w} 24px 'Noto Sans KR'`, FONT_SAMPLE))),
  new Promise((done) => setTimeout(done, 3000)),
]).catch(() => {});

// 그림도 전부 받은 뒤에 시작한다 (느린 연결에서 배경 없이 블록만 먼저 보이는 것을 막는다). 길어도 20초만 기다림
for (const path of Object.keys(CROP)) img(path);
for (const bg of ['hangang', 'bukchon', 'namsan']) img(`assets/seoul/backgrounds/${bg}.webp`);
for (const [chapter, list] of Object.entries(HATE)) list.forEach((size, n) => img(`assets/hate/${chapter}/0${n + 1}.png`));
for (const name of ['glass-panel', 'steel-column', 'steel-beam']) img(`assets/meta/modules/${name}.webp`);
for (const name of ['trajectory-dot', 'selection-outline', 'debris-dust']) img(`${SPRITE}${name}.webp`);
img('assets/meta-logo.svg');
const loadStart = performance.now();
let fontsDone = false;
fontsReady.then(() => { fontsDone = true; });
function loading(now) {
  const all = Object.values(IMG), got = all.filter((im) => im.complete).length;
  if (fontsDone && (got === all.length || now - loadStart > 20000)) { last = performance.now(); requestAnimationFrame(frame); return; }
  // 기다리는 동안: 검은 바탕에 채워지는 막대 하나
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 1200, 675);
  ctx.fillStyle = PANEL_EDGE; ctx.fillRect(446, 326, 308, 24);
  ctx.fillStyle = INK; ctx.fillRect(450, 330, 300, 16);
  ctx.fillStyle = CREAM; ctx.fillRect(450, 330, 300 * got / all.length, 16);
  requestAnimationFrame(loading);
}
requestAnimationFrame(loading);
