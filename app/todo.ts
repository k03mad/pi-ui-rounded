import {type CellDimensions, stripTerminalSequences, truncateToWidth} from '@earendil-works/pi-tui';

import type {Corners} from './corners.ts';

// Pi wraps each full-width overlay row in resets
const reset = '\u001B[0m\u001B]8;;\u0007';

const todo =
  // oxlint-disable-next-line no-control-regex
  /^((?:\u001B\[[\d;]+m)?\u001B\[48;2;(\d+;\d+;\d+)m(?:\u001B\[2m)?) ([✓→○] \d+\.[^\u001B]*)$/u;

export const roundTodo = (
  lines: string[],
  result: string[],
  width: number,
  size: CellDimensions,
  corner: Corners['corner'],
): void => {
  const rows = [];

  for (const line of lines) {
    if (!line.startsWith(reset) || !line.endsWith(reset)) {
      break;
    }

    const match = todo.exec(line.slice(reset.length, -reset.length));

    if (!match?.[1] || !match[2] || !match[3]) {
      break;
    }

    rows.push({style: match[1], color: match[2], text: match[3]});
  }

  for (const [y, {style, color, text}] of rows.entries()) {
    if ((y !== 0 && y !== rows.length - 1) || result[y] !== lines[y]) {
      continue;
    }

    const side = y === 0 ? 'top' : 'bottom';
    const edge = rows.length === 1 ? 'both' : side;
    const left = corner(color, size, false, edge);
    const right = corner(color, size, true, edge);

    const body = text.endsWith(' ')
      ? text.slice(0, -1)
      : stripTerminalSequences(truncateToWidth(text, width - 2, '…', true));

    result[y] = reset + left + style + body + right + reset;
  }
};
