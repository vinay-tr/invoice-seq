import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDb } from './helpers/temp.js';

const bin = join(import.meta.dirname, '..', 'bin', 'invoice-seq.js');

function cli(file) {
  return (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [bin, ...args], {
      encoding: 'utf8', env: { ...process.env, INVOICE_SEQ_DB: file },
    });
    return { status, out: stdout.trimEnd(), err: stderr.trimEnd() };
  };
}

test('the README walkthrough', (t) => {
  const run = cli(tempDb(t));
  assert.equal(run('series', 'add', 'INV', 'INV/{FY}/{SEQ:4}').status, 0);
  // next prints the number and nothing else, so $(invoice-seq next INV) works
  assert.deepEqual(run('next', 'INV', '--date', '2026-03-31'), { status: 0, out: 'INV/2025-26/0001', err: '' });
  assert.equal(run('next', 'INV', '--date', '2026-04-01', '--ref', 'order-1').out, 'INV/2026-27/0001');
  const retry = run('next', 'INV', '--ref', 'order-1');
  assert.equal(retry.out, 'INV/2026-27/0001');
  assert.match(retry.err, /already has a number/);
  assert.match(run('void', 'INV/2026-27/0001', '--reason', 'typo').out, /is void: typo/);
  assert.equal(run('next', 'INV', '--date', '2026-04-02').out, 'INV/2026-27/0002');
  assert.match(run('report', '--from', '2026-04-01', '--to', '2026-04-30').out, /INV\/2026-27\/0001 +INV\/2026-27\/0002 +2 +1 +1/);
  assert.equal(JSON.parse(run('list', '--fy', '2026-27', '--json').out).length, 2);
  assert.match(run('show', 'INV/2026-27/0001').out, /voidReason +typo/);
  assert.match(run('series', 'list').out, /9999/);
  assert.match(run('audit').out, /series\.add/);
  const verify = run('verify');
  assert.equal(verify.status, 0);
  assert.match(verify.out, /^OK: 3 numbers, no gaps, 5 audit rows match/);
});

test('--csv on list and report, quoting and formula guard included', (t) => {
  const run = cli(tempDb(t));
  assert.equal(run('series', 'add', 'INV', 'INV/{FY}/{SEQ:4}').status, 0);
  run('next', 'INV', '--date', '2026-04-01', '--ref', '=order-1');
  run('next', 'INV', '--date', '2026-04-02');
  run('void', 'INV/2026-27/0001', '--reason', 'wrong, "customer"');
  run('void', 'INV/2026-27/0002', '--reason', '=SUM(A1:A2)');
  const list = run('list', '--csv');
  assert.equal(list.status, 0);
  assert.deepEqual(list.out.split('\n'), [
    'number,date,status,ref,voidReason',
    `INV/2026-27/0001,2026-04-01,void,'=order-1,"wrong, ""customer"""`,
    `INV/2026-27/0002,2026-04-02,void,,'=SUM(A1:A2)`,
  ]);
  const report = run('report', '--from', '2026-04-01', '--to', '2026-04-30', '--csv');
  assert.equal(report.out, 'series,from,to,total,cancelled,net\nINV,INV/2026-27/0001,INV/2026-27/0002,2,2,0');
  assert.equal(run('list', '--csv', '--json').status, 2);
});

test('a mistyped database path is an error, not a fresh book starting at 1', (t) => {
  const file = tempDb(t);
  const result = cli(file)('next', 'INV');
  assert.equal(result.status, 1);
  assert.match(result.err, /No database at/);
  assert.equal(existsSync(file), false);
});

test('exit codes: 1 when refused, 2 for wrong usage', (t) => {
  const run = cli(tempDb(t));
  assert.equal(run('check', 'INV/2026-27/0001').status, 0);
  assert.equal(run('check', 'INV/2026-27/00001').status, 1);
  assert.equal(run('series', 'add', 'INV', 'INV/{FY}/{SEQ:5}').status, 1);
  for (const args of [['bogus'], ['series'], ['toString'], ['next'], ['next', 'INV', '--nope'], ['report']]) {
    run('series', 'add', 'INV', 'INV/{FY}/{SEQ:4}');
    assert.equal(run(...args).status, 2, args.join(' '));
  }
  assert.match(run('--help').out, /Exit codes/);
});
