// Ported from original src/polygon.py (MIT, Copyright (c) 2014 Estevao)
// 원본의 나무 블록(기둥 20x85, 빔 85x20). 앵그리휴먼에서는 혐오 댓글 캡처·파란 기둥·META 타워 부품.

class Polygon {
  // skin: 블록에 입힐 그림 파일 경로
  constructor(pos, length, height, world, mass, skin) {
    this.skin = skin;
    this.img = img(skin);
    // 혐오 댓글 캡처는 약 50px 칸으로 나뉘어, 맞은 칸만 부서진다 (기둥·들보·META 부품은 통째로 한 칸)
    this.cells = skin.includes('/hate/') ? Math.max(1, Math.round(length / 50)) : 1;
    this.dead = new Set(); // 부서질 칸 번호
    this.u0 = 0; this.u1 = 1; // 그림에서 이 블록이 차지하는 가로 범위 (쪼개진 조각은 일부만)
    const p = toScreen(pos[0], pos[1]);
    this.length = length;
    this.height = height;
    this.body = Matter.Bodies.rectangle(p.x, p.y, length, height, {
      friction: 0.5, label: 'wood',
    });
    Matter.Body.setMass(this.body, mass);
    this.body.owner = this;
    Matter.Composite.add(world, this.body);
  }

  draw(ctx) {
    const b = this.body, w = this.length, h = this.height;
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    if (this.skin.endsWith('meta-logo.svg')) { // META 간판: 흰 판 + 실제 로고
      ctx.fillStyle = '#fff';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#2b2140';
      ctx.strokeRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
      const lw = w - 28, lh = lw * 191 / 948;
      if (this.img.complete && this.img.naturalWidth) ctx.drawImage(this.img, -lw / 2, -lh / 2, lw, lh);
    } else if (this.img.complete && this.img.naturalWidth) {
      const [sx, sy, sw, sh] = srcRect(this.img);
      ctx.drawImage(this.img, sx + this.u0 * sw, sy, (this.u1 - this.u0) * sw, sh, -w / 2, -h / 2, w, h);
    }
    if (this.skin.includes('/hate/')) { // 캡처에는 픽셀 아트 외곽선 색의 굵은 테두리
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#2b2140';
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    }
    ctx.restore();
  }
}
