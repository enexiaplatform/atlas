import '../scripts/enexia-contract.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { atlasShell } from '../src/enexiaContext.ts';

test('only Atlas display context reaches the shell and workspace switches replace it', () => {
  const first = { name: 'First', role: 'viewer', organization_id: 'secret', id: 'private' };
  assert.deepEqual(atlasShell(first, true), {
    app: 'atlas', identity: 'demo', workspace: 'First', launch: ['memoire'],
  });
  assert.equal(atlasShell({ ...first, name: 'Second' }, false).workspace, 'Second');
  assert.deepEqual(atlasShell({ ...first, role: '' }, false).launch, []);
});
