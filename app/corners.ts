import {Buffer} from 'node:buffer';
import {deflateSync} from 'node:zlib';

import {allocateImageId, type CellDimensions, deleteKittyImage} from '@earendil-works/pi-tui';

// the two combining marks select row 0 and column 0 of a Kitty virtual placement
const placeholder = '\u{10EEEE}\u0305\u0305';

type Edge = 'top' | 'bottom' | 'both';

export interface Corners {
  corner: (color: string, size: CellDimensions, right: boolean, edge: Edge) => string;
  clear: () => void;
}

const upload = (
  id: number,
  color: string,
  {widthPx: width, heightPx: height}: CellDimensions,
  right: boolean,
  edge: Edge,
): void => {
  const rgb = color.split(';').map(Number);
  const radius = Math.min(width, height / 2);
  const pixels = Buffer.alloc(width * height * 4);

  for (let y = 0; y < height; y++) {
    const distance = edge === 'both' ? Math.min(y, height - 1 - y) : y;
    const dy = Math.max(0, radius - distance - 0.5);
    const row = edge === 'bottom' ? height - 1 - y : y;

    for (let x = 0; x < width; x++) {
      const dx = Math.max(0, radius - x - 0.5);
      const alpha = Math.max(0, Math.min(1, radius + 0.5 - Math.hypot(dx, dy)));
      const column = right ? width - 1 - x : x;
      const offset = (row * width + column) * 4;
      pixels.set(rgb, offset);
      pixels[offset + 3] = Math.round(alpha * 255);
    }
  }

  // oxlint-disable-next-line node/no-sync -- the single-cell image must precede its first placeholder
  const data = deflateSync(pixels).toString('base64');

  process.stdout.write(
    `\u001B_Ga=T,U=1,f=32,o=z,q=2,i=${id},s=${width},v=${height},c=1,r=1;${data}\u001B\\`,
  );
};

export const createCorners = (): Corners => {
  const cache = new Map<string, number>();

  const corner: Corners['corner'] = (color, size, right, edge) => {
    const key = `${size.widthPx}:${size.heightPx}:${color}:${right}:${edge}`;
    let id = cache.get(key);

    if (!id) {
      // the placeholder's foreground color carries a 24-bit image ID
      do {
        id = allocateImageId() % 256 ** 3;
      } while (!id || [...cache.values()].includes(id));

      upload(id, color, size, right, edge);
      cache.set(key, id);
    }

    const red = Math.floor(id / 256 ** 2);
    const green = Math.floor(id / 256) % 256;
    return `\u001B[0;38;2;${red};${green};${id % 256}m${placeholder}\u001B[0m`;
  };

  const clear = (): void => {
    if (cache.size > 0) {
      process.stdout.write([...cache.values()].map(id => deleteKittyImage(id)).join(''));
      cache.clear();
    }
  };

  return {corner, clear};
};
