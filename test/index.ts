import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';

import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {
  Container,
  getCapabilities,
  getCellDimensions,
  ScrollView,
  setCapabilities,
  setCellDimensions,
  TuiAltScreen,
  VStack,
} from '@earendil-works/pi-tui';
import {renderLayoutFrame} from '@earendil-works/pi-tui/dist/layout.js';

import rounded from '../app/index.ts';

type Apply = (lines: string[], frame?: object) => string[];

const install = (
  t: TestContext,
  on = t.mock.fn(),
): {
  caps: ReturnType<typeof getCapabilities>;
  proto: {applySelection: Apply};
  base: Apply;
  pi: ExtensionAPI;
  on: typeof on;
  start: (event: object, ctx: object) => void;
  dispose: () => void;
  ctx: object;
  state: {showImages: boolean; selected?: string[]};
} => {
  const caps = getCapabilities();
  const dimensions = getCellDimensions();

  const proto = TuiAltScreen.prototype as unknown as {
    applySelection: (lines: string[], frame?: object) => string[];
  };

  const original = proto.applySelection;

  t.after(() => {
    proto.applySelection = original;
    setCapabilities(caps);
    setCellDimensions(dimensions);
  });

  const output = Object.create(process.stdout);
  output.write = t.mock.fn();
  Object.defineProperty(output, 'isTTY', {value: true});
  t.mock.getter(process, 'stdout', () => output);
  const state: {selected?: string[]; showImages: boolean} = {showImages: true};
  const base = (lines: string[], _frame?: object): string[] => state.selected ?? lines;
  proto.applySelection = base;

  const pi = {
    on,
    getSettings: () => ({terminal: {showImages: state.showImages}}),
  } as unknown as ExtensionAPI;

  rounded(pi);
  const start = on.mock.calls[0]?.arguments[1];
  const dispose = on.mock.calls[1]?.arguments[1];
  const ctx = {mode: 'tui'};

  return {caps, proto, base, pi, on, start, dispose, ctx, state};
};

test('does not wrap terminals without image support', t => {
  const {caps, proto, base, start, ctx} = install(t);
  start({}, {mode: 'rpc'});
  setCapabilities({...caps, images: null});

  start({}, ctx);

  assert.equal(proto.applySelection, base);
});

test('requires true color for Kitty decorations', t => {
  const {caps, proto, base, start, ctx} = install(t);
  setCapabilities({...caps, images: 'kitty', trueColor: false});

  start({}, ctx);

  assert.equal(proto.applySelection, base);
});

test('replaces the previous wrapper on restart', t => {
  const {caps, proto, base, start, ctx} = install(t);
  setCapabilities({...caps, images: 'kitty', trueColor: true});
  start({}, ctx);
  const previous = proto.applySelection;

  start({}, ctx);

  assert.notEqual(proto.applySelection, previous);
  assert.notEqual(proto.applySelection, base);
});

const card = (
  t: TestContext,
): ReturnType<typeof install> & {
  apply: Apply;
  lines: string[];
  frame: ReturnType<typeof renderLayoutFrame>;
  line: string;
  box: ReturnType<typeof renderLayoutFrame>['root'];
} => {
  const runtime = install(t);
  const {caps, proto, base, start, ctx} = runtime;
  setCapabilities({...caps, images: 'kitty', trueColor: true});
  start({}, ctx);
  const line = '\u001B[48;2;1;2;3m text \u001B[49m';
  const lines = [line, line, line, 'plain \u001B[49m', '\u001B_G'];
  const content = {render: (): string[] => lines, invalidate: t.mock.fn()};
  const view = new ScrollView(content, {primary: true});
  const root = new VStack([new Container(), {component: view, basis: 0, grow: 1}]);
  const frame = renderLayoutFrame(root, 6, 6, t.mock.fn());

  const box = frame.root.children[1];

  assert.ok(box);

  const apply = Reflect.get(proto, 'applySelection') as typeof base;

  return {...runtime, apply, lines, frame, line, box};
};

test('leaves missing or unrelated layouts unchanged', t => {
  const {apply, lines, frame} = card(t);

  assert.equal(apply(lines), lines);
  assert.equal(apply(lines, {...frame, width: 2}), lines);
  assert.equal(apply(lines, {...frame, primaryScrollView: new ScrollView(new Container())}), lines);
});

for (const [widthPx, heightPx] of [
  [0, 1],
  [1, 0],
  [129, 5],
  [1, 257],
] as const) {
  test(`skips unsupported cell dimensions ${widthPx}x${heightPx}`, t => {
    const {apply, lines, frame} = card(t);

    setCellDimensions({widthPx, heightPx});
    assert.equal(apply(lines, frame), lines);
  });
}

test('respects disabled images', t => {
  const {apply, lines, frame, state} = card(t);
  setCellDimensions({widthPx: 6, heightPx: 12});

  state.showImages = false;

  assert.equal(apply(lines, frame), lines);
});

test('rounds only the exposed card edges', t => {
  const {apply, lines, frame, line, box} = card(t);
  setCellDimensions({widthPx: 6, heightPx: 12});

  const result = apply(lines, frame);

  assert.match(result[0] ?? '', /\u{10EEEE}/u);
  assert.equal(result[1], line);
  assert.match(result[2] ?? '', /\u{10EEEE}/u);
  assert.equal(result[3], lines[3]);

  box.scrollContentLines = [line, line];

  assert.match(apply([line, line], frame)[1] ?? '', /\u{10EEEE}/u);
});

test('preserves selection highlighting', t => {
  const {apply, lines, frame, line, state} = card(t);
  setCellDimensions({widthPx: 6, heightPx: 12});

  state.selected = ['XtextX', line, ' text \u001B[27m'];

  assert.deepEqual(apply(lines, frame), state.selected);
});

test('leaves mismatched lines unchanged', t => {
  const {apply, frame} = card(t);

  setCellDimensions({widthPx: 6, heightPx: 12});

  assert.deepEqual(apply(['other'], frame), ['other']);
});

test('supports removing wrappers in either order', t => {
  const {apply, lines, frame, pi, on, dispose, proto, base, ctx} = card(t);
  setCellDimensions({widthPx: 6, heightPx: 12});
  rounded(pi);
  on.mock.calls[2]?.arguments[1]({}, ctx);

  dispose();

  assert.equal(apply(lines, frame), lines);

  on.mock.calls[3]?.arguments[1]();

  assert.equal(proto.applySelection, base);
});
