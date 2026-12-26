import assert from 'node:assert/strict';
import {test} from 'node:test';

import {segment} from '../../app/lib/column.ts';

test('keeps adjacent column resets outside the selected segment and never splits wide cells', () => {
  const reset = '\u001B[0m\u001B]8;;\u0007';

  assert.deepEqual(segment(`ab${reset}中cd`, {x: 2, width: 2}), {
    before: `ab${reset}`,
    text: '中',
    after: 'cd',
  });

  assert.deepEqual(segment('ab', {x: 0, width: 1}), {before: '', text: 'a', after: 'b'});
  assert.equal(segment('中', {x: 0, width: 1}), undefined);
  assert.equal(segment('a', {x: 0, width: 3}), undefined);
});
