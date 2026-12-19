import {sliceByColumn, visibleWidth} from '@earendil-works/pi-tui';

// Pi separates composed columns with a style and hyperlink reset
const reset = '\u001B[0m\u001B]8;;\u0007';

export interface Column {
  x: number;
  width: number;
}

interface Segment {
  before: string;
  text: string;
  after: string;
}

// slice prefixes from column zero so inherited styles are not replayed into adjacent columns
export const segment = (line: string, {x, width}: Column): Segment | undefined => {
  const left = x === 0 ? '' : sliceByColumn(line, 0, x, true);
  const through = sliceByColumn(line, 0, x + width, true);
  const before = line.startsWith(reset, left.length) ? left + reset : left;
  const text = through.slice(before.length);

  if (!line.startsWith(through) || visibleWidth(text) !== width) {
    return;
  }

  return {before, text, after: line.slice(through.length)};
};
