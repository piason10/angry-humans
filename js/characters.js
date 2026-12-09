// Ported from original src/characters.py (MIT, Copyright (c) 2014 Estevao)
// 좌표는 원본(pymunk, y축 위쪽) 그대로 받고, 화면 좌표(y축 아래쪽)로 바꿔 Matter 바디를 만든다.

function toScreen(x, y) {
  return { x: x, y: 600 - y };
}

// 에셋 그림에는 둘레에 투명한 여백(약 8px)이 있어, 그대로 그리면 바닥에서 떠 보인다.
// 맞닿아 쌓이거나 바닥에 서는 그림은 여백을 뺀 이 범위 [x, y, w, h]만 잘라 그린다.
const CROP = {
  'assets/seoul/sprites/pause.webp': [8, 8, 300, 290],
  'assets/seoul/sprites/restart.webp': [8, 8, 298, 290],
  'assets/seoul/sprites/next.webp': [141, 124, 973, 974],
  'assets/seoul/sprites/help.webp': [59, 52, 394, 395],
  'assets/seoul/sprites/play.webp': [58, 52, 396, 395],
  'assets/seoul/sprites/home.webp': [59, 52, 394, 395],
  'assets/cast/together.webp': [55, 56, 1921, 641],
  'assets/seoul/sprites/platform-hangang.webp': [8, 9, 457, 225],
  'assets/seoul/sprites/platform-namsan.webp': [8, 9, 457, 225],
  'assets/seoul/sprites/platform-bukchon.webp': [8, 9, 458, 225],
  'assets/seoul/sprites/support-blue.webp': [8, 8, 74, 298],
  'assets/seoul/sprites/beam-purple.webp': [9, 8, 370, 71],
  'assets/seoul/sprites/slingshot-mint.webp': [8, 10, 203, 377],
  'assets/seoul/sprites/woman-20s-idle.webp': [8, 8, 213, 326],
  'assets/seoul/sprites/man-40s-idle.webp': [8, 8, 220, 334],
  'assets/seoul/sprites/grandfather-70s-idle.webp': [8, 8, 220, 327],
  'assets/cast/sprites/man-20s-idle.webp': [9, 8, 218, 377],
  'assets/cast/sprites/man-20s-flight.webp': [8, 8, 363, 320],
  'assets/cast/sprites/girl-teens-idle.webp': [8, 8, 277, 349],
  'assets/cast/sprites/girl-teens-flight.webp': [8, 8, 352, 295],
  'assets/cast/sprites/elderly-rally-participant-idle.webp': [8, 8, 421, 477],
  'assets/cast/sprites/elderly-rally-participant-flight.webp': [9, 8, 566, 417],
  'assets/cast/sprites/candlelight-idle.webp': [8, 9, 368, 622],
  'assets/cast/sprites/candlelight-flight.webp': [8, 8, 455, 564],
  'assets/cast/portraits/man-20s.webp': [89, 73, 542, 543],
  'assets/cast/portraits/girl-teens.webp': [90, 73, 541, 543],
  'assets/cast/portraits/elderly-rally-participant.webp': [74, 86, 740, 713],
  'assets/cast/portraits/candlelight-participant.webp': [75, 85, 575, 559],
  'assets/meta/modules/glass-panel.webp': [8, 8, 266, 266],
  'assets/meta/modules/steel-column.webp': [8, 8, 84, 361],
  'assets/meta/modules/steel-beam.webp': [8, 8, 457, 81],
};
// 그림에서 실제로 그릴 범위 (여백을 뺀 범위, 없으면 전체)
function srcRect(im) {
  return im.crop || [0, 0, im.naturalWidth, im.naturalHeight];
}

// 그림 파일을 한 번만 불러 돌려 쓴다
const IMG = {};
function img(path) {
  if (!IMG[path]) {
    const im = IMG[path] = new Image();
    im.crop = CROP[path];
    let tries = 0; // 불러오기에 실패하면 빈 칸으로 남으므로 몇 번 다시 시도
    im.onerror = () => { if (tries++ < 3) setTimeout(() => { im.src = path + '?retry=' + tries; }, 500); };
    im.src = path;
  }
  return IMG[path];
}

// 원본의 새. 앵그리휴먼에서는 서울 사람 3명 (type 0 20대 여성, 1 40대 남성, 2 70대 할아버지)
class Bird {
  // dir: 화면 좌표 기준 단위 발사 방향
  constructor(distance, dir, x, y, world) {
    this.life = 20;
    const p = toScreen(x, y);
    this.body = Matter.Bodies.circle(p.x, p.y, 24, { // 원본 12 -> 2배 (사람 그림이 보이도록)
      restitution: 0.95, friction: 1, label: 'bird',
      collisionFilter: { group: -1 }, // 사람끼리는 부딪히지 않는다 (서로 진로를 막지 않게)
    });
    Matter.Body.setMass(this.body, 5);
    // 원본: impulse = distance * 53, mass 5 -> 속도 = distance * 10.6 px/s
    const speed = distance * 53 / 5 / 60; // Matter는 1/60초 스텝당 px
    Matter.Body.setVelocity(this.body, { x: dir.x * speed, y: dir.y * speed });
    this.body.owner = this;
    Matter.Composite.add(world, this.body);
  }
}
// 원본의 Pig(표적)는 없앴다: 앵그리휴먼은 표적 없이 혐오 블록 자체를 부순다.
