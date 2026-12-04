// Ported from original src/level.py (MIT, Copyright (c) 2014 Estevao)
// 원본 12개 레벨은 포팅 뒤 앵그리휴먼의 4챕터로 바꿨다 (원본 레벨은 git 기록 826e54e 이전 참고). 좌표는 pymunk 좌표계.

// 가공한 혐오 댓글 캡처의 원본 픽셀 크기 (assets/hate/<챕터>/NN.png). 게임에서는 HATE_SCALE배로 쓴다.
const HATE = {
  gender: [[1062, 338], [450, 202], [998, 243], [506, 218]],
  generation: [[642, 192], [698, 216], [558, 194], [672, 233], [448, 217], [1045, 363]],
  politics: [[822, 220], [1008, 260], [1028, 315], [1028, 255], [580, 223], [974, 217], [870, 217]],
};
const HATE_SCALE = 0.3; // 0.4에서 줄임: 블록을 더 많이 쌓기 위해

class Level {
  constructor(columns, beams, world) {
    this.columns = columns; // 파란 기둥
    this.beams = beams;     // 혐오 댓글 캡처, META 타워 블록
    this.world = world;
    this.number = 0;
  }

  // 댓글 블록 하나를 높이 y 위에 놓고, 그 윗면 높이를 돌려준다
  comment(chapter, n, x, y) {
    const [pw, ph] = HATE[chapter][n - 1];
    const w = pw * HATE_SCALE, h = ph * HATE_SCALE;
    this.beams.push(new Polygon([x, y + h / 2], w, h, this.world, 2 * Math.max(1, Math.round(w / 50)), `assets/hate/${chapter}/0${n}.png`));
    return y + h;
  }

  // 기둥·들보는 그림 비율 그대로, 한 가지 크기만 쓴다 (늘리지 않고 여러 개를 놓는다)
  // 파란 기둥(18x70)들을 높이 y 위에 세우고, 그 윗면 높이를 돌려준다
  pillars(xs, y) {
    for (const x of xs) this.columns.push(new Polygon([x, y + 35], 18, 70, this.world, 5, 'assets/seoul/sprites/support-blue.webp'));
    return y + 70;
  }

  // 보라 들보(94x18) n개를 x를 가운데로 나란히 놓고, 그 윗면 높이를 돌려준다
  beams_row(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.columns.push(new Polygon([x + (i - (n - 1) / 2) * 94, y + 9], 94, 18, this.world, 5, 'assets/seoul/sprites/beam-purple.webp'));
    }
    return y + 18;
  }

  // 한 층 더: 들보 n개 → 기둥 → 캡처
  floor(chapter, num, x, y, n, xs) {
    return this.comment(chapter, num, x, this.pillars(xs, this.beams_row(x, y, n)));
  }

  // 문 모양 하나: 기둥 둘 + 들보 하나. 그 윗면 높이를 돌려준다
  gate(x, y) {
    return this.beams_row(x, this.pillars([x - 32, x + 32], y), 1);
  }

  // 혐오 챕터는 챕터마다 레벨 2개 (댓글 17장을 2~4장씩 나눔).
  // 출연: 남녀 = 20대 남·녀(2번씩) / 세대 = 10대 여·40대 남·70대 할아버지(1번씩) / 정치 = 태극기·촛불(2번씩)
  // cast: 이 레벨에 나오는 사람 번호들 (js/main.js 의 PEOPLE), each: 한 사람당 발사 횟수
  hate(title, bg, cast, each) {
    this.title = title;
    this.bg = bg;
    this.cast = cast;
    this.shots = cast.map(() => each);
  }

  // 챕터 1 남녀 갈등 (한강): 레벨마다 남자 비하 하나, 여자 비하 하나씩 (1/2 = 댓글 3, 2 / 2/2 = 댓글 1, 4)
  build_1() {
    this.hate('남녀 갈등 2', 'hangang', [3, 0], 2);
    let y = this.comment('gender', 1, 990, 60);
    this.gate(940, y);
    y = this.comment('gender', 4, 990, this.gate(1040, y));
    this.gate(990, y);
    this.gate(650, this.gate(650, 60));
  }

  build_0() {
    this.hate('남녀 갈등 1', 'hangang', [3, 0], 2);
    let y = this.comment('gender', 3, 1000, 60);
    y = this.floor('gender', 2, 1000, y, 3, [950, 1050]);
    this.gate(1000, y);
    this.gate(620, 60);
    this.gate(670, this.gate(720, 60));
  }

  // 챕터 2 · 세대 갈등 (북촌)
  build_2() {
    this.hate('세대 갈등 1', 'bukchon', [4, 1, 2], 1);
    let y = this.comment('generation', 6, 1000, 60);
    y = this.floor('generation', 1, 1000, y, 3, [930, 1070]);
    this.floor('generation', 5, 1000, y, 2, [960, 1040]);
    this.gate(640, this.gate(640, 60));
  }

  build_3() {
    this.hate('세대 갈등 2', 'bukchon', [4, 1, 2], 1);
    let y = this.comment('generation', 2, 990, 60);
    y = this.floor('generation', 3, 990, y, 2, [930, 1050]);
    this.gate(990, y);
    y = this.comment('generation', 4, 660, this.pillars([600, 720], 60));
    this.gate(660, y);
  }

  // 챕터 3 · 정치 갈등 (남산): 좌·우 댓글을 한 레벨 안에 섞어 쌓음
  build_4() {
    this.hate('정치 갈등 1', 'namsan', [5, 6], 2);
    let y = this.comment('politics', 3, 1010, 60);
    y = this.floor('politics', 1, 1010, y, 3, [920, 1100]);
    this.floor('politics', 5, 1010, y, 2, [955, 1065]);
    // 앞쪽 가림 구조물: 문을 3, 2, 1개로 쌓은 4층 피라미드 (원래는 2층 문 한 줄)
    let top = 60;
    for (const xs of [[540, 640, 740], [540, 640, 740], [590, 690], [640]]) {
      let t; for (const x of xs) t = this.gate(x, top);
      top = t;
    }
  }

  build_5() {
    this.hate('정치 갈등 2', 'namsan', [5, 6], 2);
    let y = this.comment('politics', 4, 1020, 60);
    y = this.floor('politics', 2, 1020, y, 3, [910, 1020, 1130]);
    this.gate(960, y);
    this.gate(1080, y);
    y = this.comment('politics', 6, 620, 60);
    y = this.floor('politics', 7, 620, y, 3, [520, 620, 720]);
    this.gate(620, y);
  }

  // 챕터 4 · META 타워 (원본에 없는 새 레벨). assets/meta 부품을 따로따로 쌓아 물리로 무너뜨린다
  // 한 층 = 유리 5칸(52x52) + 양쪽 기둥(12x52) + 위에 보 4개(72x13). 6층 위에 간판. 부품은 그림 비율 그대로.
  // 에셋 안내문의 3칸×4층은 2발에 무너져서 5칸×6층으로 키움 (모의 발사로 조정)
  build_6() {
    this.title = 'META';
    this.bg = 'namsan';
    const part = (name, x, y, w, h, mass) => this.beams.push(new Polygon([x, y], w, h, this.world, mass, `assets/meta/modules/${name}.webp`));
    let y = 60;
    for (let f = 0; f < 6; f++) {
      for (const x of [846, 898, 950, 1002, 1054]) part('glass-panel', x, y + 26, 52, 52, 10);
      for (const x of [814, 1086]) part('steel-column', x, y + 26, 12, 52, 8);
      for (const x of [842, 914, 986, 1058]) part('steel-beam', x, y + 58.5, 72, 13, 5);
      y += 65;
    }
    this.beams.push(new Polygon([950, y + 24], 150, 48, this.world, 5, 'assets/meta-logo.svg')); // 간판은 실제 로고
  }

  load_level() {
    if (typeof this['build_' + this.number] !== 'function') this.number = 0;
    this.cast = [0, 3, 4, 1, 2, 5, 6]; // 20대 여자, 20대 남자, 10대 여자, 40대 남자, 70대 할아버지, 태극기 든 할아버지, 촛불 든 시민 (등장한 순서)
    // 기본(META): 7명 전원이 한 번씩 (원본은 새 4마리). 혐오 레벨은 hate()에서 정함
    this.shots = this.cast.map(() => 1);
    this['build_' + this.number]();
  }
}
