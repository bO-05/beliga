import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PATTERNS } from '../tools/leak-scan.mjs';

// The pre-publish gate must pass on a clean repo: its own pattern
// definitions are not leaks. It must still catch planted shapes,
// assembled here from fragments so this file stays clean too.
test('leak scan: no self-hit, planted shapes still caught', () => {
  const own = readFileSync(new URL('../tools/leak-scan.mjs', import.meta.url), 'utf8');
  for (const [name, rx] of Object.entries(PATTERNS))
    for (const line of own.split('\n'))
      assert.ok(!rx.test(line), `${name} matches scanner source: ${line.trim()}`);
  const planted = {
    'fly-token': 'fo' + '1_' + 'x'.repeat(8),
    'sk-key': 'sk-' + 'A'.repeat(20),
    bearer: 'Bearer ' + 'a'.repeat(20),
    'personal-email': 'denso' + 'deto' + '@example.com',
  };
  for (const [name, sample] of Object.entries(planted))
    assert.ok(PATTERNS[name].test(sample), `${name} misses planted shape`);
});
