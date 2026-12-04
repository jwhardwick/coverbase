import { createCanvas } from '@napi-rs/canvas';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';

const PAGES = 6;
const IMAGE_WIDTH = 1000;

export async function openPdf(
  bytes: Uint8Array,
): Promise<{ text: string; image: string } | null> {
  const loading = getDocument({
    data: bytes.slice(),
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    const doc = await loading.promise;
    const pages: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, PAGES); n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' '));
    }
    const text = pages.join('\n');
    if (text.trim()) return { text, image: '' };
    const page = await doc.getPage(1);
    const viewport = page.getViewport({
      scale: IMAGE_WIDTH / page.getViewport({ scale: 1 }).width,
    });
    const canvas = createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );
    await page.render({
      canvas: canvas as never,
      canvasContext: canvas.getContext('2d') as never,
      viewport,
    }).promise;
    return {
      text: '',
      image: `data:image/jpeg;base64,${canvas.toBuffer('image/jpeg', 75).toString('base64')}`,
    };
  } catch {
    return null;
  } finally {
    await loading.destroy();
  }
}
