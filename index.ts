import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {
  getCapabilities,
  getCellDimensions,
  type ScrollView,
  TuiAltScreen,
} from '@earendil-works/pi-tui';

import {segment} from './app/column.ts';
import {createCorners} from './app/corners.ts';

// the transcript can include OSC 133 markers before the background color
// oxlint-disable-next-line no-control-regex
const fill = /^(?:\u001B\]133;[ABC]\u0007)*(\u001B\[48;2;(\d+;\d+;\d+)m)/u;
const end = ' \u001B[49m';

interface Box {
  children: Box[];
  scrollView?: ScrollView;
  scrollContentLines?: readonly string[];
  rect: {x: number; y: number; width: number; height: number};
}

interface Frame {
  width: number;
  primaryScrollView?: ScrollView;
  root: Box;
}

interface Screen {
  applySelection: (lines: string[], frame?: Frame) => string[];
}

// shared with pi-ui-clean-copy so either wrapper can unlink itself first
const PREVIOUS = Symbol.for('k03mad.applySelection.previous.v1');

interface SelectionLink {
  applySelection: Screen['applySelection'] & {[PREVIOUS]?: SelectionLink};
}

const findView = (box: Box, view: ScrollView): Box | undefined => {
  if (box.scrollView === view) {
    return box;
  }

  for (const child of box.children) {
    const found = findView(child, view);

    if (found) {
      return found;
    }
  }

  return undefined;
};

const install = (pi: ExtensionAPI): (() => void) | undefined => {
  const screen = TuiAltScreen.prototype as unknown as Screen;
  const previous = {applySelection: screen.applySelection};

  if (typeof previous.applySelection !== 'function') {
    return;
  }

  const {corner, clear} = createCorners();
  let enabled = true;

  // draw after selection: Pi inverts foreground colors, which Kitty uses as image IDs
  const render = function (this: Screen, lines: string[], frame?: Frame): string[] {
    const selected = previous.applySelection.call(this, lines, frame);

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

    const box = view && findView(frame.root, view);
    const source = box?.scrollContentLines;

    if (!view || !box || !source || box.rect.width < 3) {
      return selected;
    }

    const result = [...selected];

    for (let row = 0; row < box.rect.height; row++) {
      const index = view.scrollTop + row;
      const y = box.rect.y + row;
      const line = lines[y];
      const output = selected[y];
      const originalLine = source[index];

      if (!output || !line || !originalLine?.endsWith(end) || line.includes('\u001B_G')) {
        continue;
      }

      const match = fill.exec(originalLine);

      if (!match?.[1] || !match[2]) {
        continue;
      }

      // check the original neighbours even if the viewport clips part of the card
      const [, background, color] = match;
      const above = fill.exec(source[index - 1] ?? '')?.[1] === background;
      const below = fill.exec(source[index + 1] ?? '')?.[1] === background;

      if (above === below) {
        continue;
      }

      const part = segment(line, box.rect);
      const painted = line === output ? part : segment(output, box.rect);

      if (!part?.text.startsWith(`${background} `) || !painted) {
        continue;
      }

      const edge = above ? 'bottom' : 'top';
      let body = painted.text;

      // only replace padding untouched by the selection and scrollbar
      if (body.startsWith(`${background} `)) {
        body = corner(color, size, false, edge) + background + body.slice(background.length + 1);
      }

      // the inverse-video reset immediately after the cell means it is selected
      if (
        part.text.endsWith(' ') &&
        body.endsWith(' ') &&
        !painted.after.startsWith('\u001B[27m')
      ) {
        body = body.slice(0, -1) + corner(color, size, true, edge);
      }

      result[y] = painted.before + body + painted.after;
    }

    return result;
  };

  screen.applySelection = Object.assign(render, {[PREVIOUS]: previous});

  return () => {
    enabled = false;

    let link: SelectionLink | undefined = screen;

    while (link && link.applySelection !== render) {
      link = link.applySelection[PREVIOUS];
    }

    if (link) {
      link.applySelection = previous.applySelection;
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
