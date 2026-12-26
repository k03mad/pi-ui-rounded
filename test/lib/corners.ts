import assert from 'node:assert/strict';
import {test} from 'node:test';
import {promisify} from 'node:util';
import {inflate} from 'node:zlib';

import {createCorners} from '../../app/lib/corners.ts';

test('uploads and reuses mirrored RGBA corners and deletes each cached image once', async t => {
  const output = t.mock.method(process.stdout, 'write', () => true);
  const {corner, clear} = createCorners();
  const size = {widthPx: 4, heightPx: 8};

  const first = corner('1;2;3', size, false, 'top');

  assert.equal(corner('1;2;3', size, false, 'top'), first);
  assert.notEqual(corner('1;2;3', size, true, 'bottom'), first);

  clear();
  clear();
  const commands = output.mock.calls.map(c => String(c.arguments[0]));
  output.mock.restore();

  assert.equal(commands.length, 3);
  assert.match(commands[2] ?? '', /a=d/u);

  const images = await Promise.all(
    commands.slice(0, 2).map(async command => {
      const encoded = command.split(';')[1];
      assert.ok(encoded);
      return await promisify(inflate)(Buffer.from(encoded, 'base64'));
    }),
  );

  const [top, bottom] = images;

  assert.ok(top && bottom);
  assert.equal(top.length, 128);
  assert.deepEqual([...top.subarray(0, 4)], [1, 2, 3, 0]);
  assert.equal(top.at(-1), 255);
  assert.equal(bottom.at(-1), 0);
});
