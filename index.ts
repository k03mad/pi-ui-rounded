import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {
  getCapabilities,
  getCellDimensions,
  type ScrollView,
  TuiAltScreen,
  visibleWidth,
} from '@earendil-works/pi-tui';

import {createCorners} from './app/corners.ts';
import {roundTodo} from './app/todo.ts';

// the transcript can include OSC 133 markers before the background color
// oxlint-disable-next-line no-control-regex
const fill = /^(?:\u001B\]133;[ABC]\u0007)*(\u001B\[48;2;(\d+;\d+;\d+)m)/u;
const end = ' \u001B[49m';

interface Box {
  scrollView?: ScrollView;
  scrollContentLines?: readonly string[];
  rect: {x: number; y: number; width: number; height: number};
}

interface Frame {
  width: number;
  primaryScrollView?: ScrollView;
  root: {children: Box[]};
}

interface Screen {
  applySelection: (lines: string[], frame?: Frame) => string[];
}

const install = (pi: ExtensionAPI): (() => void) | undefined => {
  const screen = TuiAltScreen.prototype as unknown as Screen;
  const original = screen.applySelection;

  if (typeof original !== 'function') {
    return;
  }

  const {corner, clear} = createCorners();
  let enabled = true;

  // draw after selection: Pi inverts foreground colors, which Kitty uses as image IDs
  const render = function (this: Screen, lines: string[], frame?: Frame): string[] {
    const selected = original.call(this, lines, frame);

    if (!enabled || !frame) {
      return selected;
    }

    const {width, primaryScrollView: view} = frame;
    const size = getCellDimensions();

    if (
      width < 3 ||
      size.widthPx < 1 ||
      size.heightPx < 1 ||
      size.widthPx > 128 ||
      size.heightPx > 256 ||
      pi.getSettings().terminal?.showImages === false
    ) {
      return selected;
    }

    const result = [...selected];
    roundTodo(lines, result, width, size, corner);

    const box = view && frame.root?.children?.find(child => child.scrollView === view);
    const source = box?.scrollContentLines;

    if (!view || !box || !source || box.rect.x !== 0 || box.rect.width !== width) {
      return result;
    }

    for (let row = 0; row < box.rect.height; row++) {
      const index = view.scrollTop + row;
      const y = box.rect.y + row;
      const line = lines[y];
      let body = selected[y];

      if (!body || !line || !source[index]?.endsWith(end)) {
        continue;
      }

      const match = fill.exec(line);

      if (!match?.[1] || !match[2] || line[match[0].length] !== ' ') {
        continue;
      }

      // check the original neighbours even if the viewport clips part of the card
      const [prefix, background, color] = match;
      const above = fill.exec(source[index - 1] ?? '')?.[1] === background;
      const below = fill.exec(source[index + 1] ?? '')?.[1] === background;

      if (above === below || line.includes('\u001B_G') || visibleWidth(line) !== width) {
        continue;
      }

      const edge = above ? 'bottom' : 'top';

      // only replace padding untouched by the selection and scrollbar
      if (body.startsWith(`${prefix} `)) {
        body = corner(color, size, false, edge) + background + body.slice(prefix.length + 1);
      }

      // Pi can drop the background reset when slicing off an unselected suffix
      if (line.endsWith(end) && (body.endsWith(end) || body.endsWith(' '))) {
        const padding = body.endsWith(end) ? end.length : 1;
        body = body.slice(0, -padding) + corner(color, size, true, edge);
      }

      result[y] = body;
    }

    return result;
  };

  screen.applySelection = render;

  return () => {
    enabled = false;

    if (screen.applySelection === render) {
      screen.applySelection = original;
    }

    clear();
  };
};

export default (pi: ExtensionAPI): void => {
  let dispose: (() => void) | undefined;

  pi.on('session_start', (_, ctx) => {
    const caps = getCapabilities();

    if (ctx.mode !== 'tui' || !process.stdout.isTTY || caps.images !== 'kitty' || !caps.trueColor) {
      return;
    }

    dispose?.();
    dispose = install(pi);
  });

  pi.on('session_shutdown', () => {
    dispose?.();
    dispose = undefined;
  });
};
