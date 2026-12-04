import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';

const SIZE = 18;
const out = new URL('../apps/desktop/resources/', import.meta.url);
mkdirSync(out, { recursive: true });

for (const scale of [1, 2]) {
  const canvas = createCanvas(SIZE * scale, SIZE * scale);
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  g.strokeStyle = '#000';
  g.fillStyle = '#000';
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(9, 9, 6.6, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(9, 9, 2.6, 0, Math.PI * 2);
  g.fill();
  writeFileSync(
    new URL(`menuBarTemplate${scale === 1 ? '' : `@${scale}x`}.png`, out),
    canvas.toBuffer('image/png'),
  );
}
