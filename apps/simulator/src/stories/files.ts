import { readFileSync } from 'node:fs';
import { type Attachment, stableId } from '../world.ts';

const dir = new URL('../../../../seed/pdf/', import.meta.url);

export function pdf(
  file: string,
  as: { filename?: string; mimeType?: string } = {},
): Attachment {
  const bytes = new Uint8Array(readFileSync(new URL(file, dir)));
  return {
    id: stableId(`attachment:${file}`, 24),
    filename: as.filename ?? file,
    mimeType: as.mimeType ?? 'application/pdf',
    bytes,
  };
}
