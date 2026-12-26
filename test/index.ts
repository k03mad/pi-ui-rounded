import assert from 'node:assert/strict';
import {test} from 'node:test';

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

test('decorates only exposed card edges, preserves selection and removes wrappers in either order', t => {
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
  let selected: string[] | undefined;
  const base = (lines: string[], _frame?: object): string[] => selected ?? lines;
  proto.applySelection = base;
  const on = t.mock.fn();
  let showImages = true;
  const pi = {on, getSettings: () => ({terminal: {showImages}})} as unknown as ExtensionAPI;
  rounded(pi);
  const start = on.mock.calls[0]?.arguments[1];
  const dispose = on.mock.calls[1]?.arguments[1];
  const ctx = {mode: 'tui'};
  start({}, {mode: 'rpc'});
  setCapabilities({...caps, images: null});
  start({}, ctx);
  assert.equal(proto.applySelection, base);
  setCapabilities({...caps, images: 'kitty', trueColor: false});
  start({}, ctx);
  assert.equal(proto.applySelection, base);
  setCapabilities({...caps, images: 'kitty', trueColor: true});
  start({}, ctx);
  const previous = proto.applySelection;
  start({}, ctx);
  assert.notEqual(proto.applySelection, previous);
  assert.notEqual(proto.applySelection, base);
  const line = '\u001B[48;2;1;2;3m text \u001B[49m';
  const lines = [line, line, line, 'plain \u001B[49m', '\u001B_G'];
  const content = {render: (): string[] => lines, invalidate: t.mock.fn()};
  const view = new ScrollView(content, {primary: true});
  const root = new VStack([new Container(), {component: view, basis: 0, grow: 1}]);
  const frame = renderLayoutFrame(root, 6, 6, t.mock.fn());
  const box = frame.root.children[1];
  assert.ok(box);
  const apply = Reflect.get(proto, 'applySelection') as typeof base;
  assert.equal(apply(lines), lines);
  assert.equal(apply(lines, {...frame, width: 2}), lines);
  assert.equal(apply(lines, {...frame, primaryScrollView: new ScrollView(new Container())}), lines);

  for (const [widthPx, heightPx] of [
    [0, 1],
    [1, 0],
    [129, 5],
    [1, 257],
  ] as const) {
    setCellDimensions({widthPx, heightPx});
    assert.equal(apply(lines, frame), lines);
  }

  setCellDimensions({widthPx: 6, heightPx: 12});
  showImages = false;
  assert.equal(apply(lines, frame), lines);
  showImages = true;
  const result = apply(lines, frame);
  assert.match(result[0] ?? '', /\u{10EEEE}/u);
  assert.equal(result[1], line);
  assert.match(result[2] ?? '', /\u{10EEEE}/u);
  assert.equal(result[3], lines[3]);
  box.scrollContentLines = [line, line];
  assert.match(apply([line, line], frame)[1] ?? '', /\u{10EEEE}/u);
  box.scrollContentLines = lines;
  selected = ['XtextX', line, ' text \u001B[27m'];
  assert.deepEqual(apply(lines, frame), selected);
  selected = undefined;
  assert.deepEqual(apply(['other'], frame), ['other']);
  rounded(pi);
  on.mock.calls[2]?.arguments[1]({}, ctx);
  dispose();
  assert.equal(apply(lines, frame), lines);
  on.mock.calls[3]?.arguments[1]();
  assert.equal(proto.applySelection, base);
});
