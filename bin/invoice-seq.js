#!/usr/bin/env node
import { userInfo } from 'node:os';
import { parseArgs } from 'node:util';
import { InvoiceSeq, InvoiceSeqError, checkNumber } from '../src/index.js';

const HELP = `invoice-seq - gapless invoice numbers for Indian GST

  invoice-seq series add NAME FORMAT [--start N] [--start-fy 2026-27]
  invoice-seq series list
  invoice-seq next SERIES [--ref ID] [--date YYYY-MM-DD] [--allow-backdate]
  invoice-seq void NUMBER --reason TEXT
  invoice-seq show NUMBER
  invoice-seq list [--series NAME] [--fy 2026-27] [--status issued|void] [--csv]
  invoice-seq report --from YYYY-MM-DD --to YYYY-MM-DD [--csv]
  invoice-seq audit
  invoice-seq verify
  invoice-seq check NUMBER

Format tokens: {FY} 2026-27   {FY2} 26-27   {FY4} 2627   {SEQ} 7   {SEQ:4} 0007

  --db FILE     database file (default: $INVOICE_SEQ_DB, then ./invoice-seq.db)
  --actor NAME  name for the audit log (default: your login name)
  --json        machine-readable output
  --csv         spreadsheet output for list and report (not with --json)

Exit codes: 0 ok, 1 refused or failed, 2 wrong usage`;

class UsageError extends Error {}

const text = { type: 'string' };
const flag = { type: 'boolean' };
const GLOBAL = { db: text, actor: text, json: flag, help: { type: 'boolean', short: 'h' } };

/** Each command: its positional arguments, its own options, and what it does. */
const COMMANDS = {
  'series add': {
    args: ['NAME', 'FORMAT'],
    options: { start: text, 'start-fy': text },
    creates: true,
    run(seq, [name, format], options) {
      const start = options.start === undefined ? 1 : Number(options.start);
      const added = seq.addSeries(name, format, { start, startFy: options['start-fy'] });
      return [added, `Added ${added.name}. First number: ${added.first}. Room for ${added.capacity} per year.`];
    },
  },
  'series list': {
    run(seq) {
      const all = seq.series();
      return [all, table(all, ['name', 'format', 'start', 'startFy', 'capacity'])];
    },
  },
  next: {
    args: ['SERIES'],
    options: { ref: text, date: text, 'allow-backdate': flag },
    run(seq, [series], options) {
      const doc = seq.issue(series, { ref: options.ref, date: options.date, allowBackdate: options['allow-backdate'] });
      if (doc.reused) console.error(`ref ${doc.ref} already has a number, dated ${doc.date}`);
      return [doc, doc.number];
    },
  },
  void: {
    args: ['NUMBER'],
    options: { reason: text },
    run(seq, [number], options) {
      const doc = seq.void(number, options.reason);
      return [doc, `${doc.number} is void: ${doc.voidReason}`];
    },
  },
  show: {
    args: ['NUMBER'],
    run(seq, [number]) {
      const doc = seq.get(number);
      return [doc, Object.entries(doc).filter(([, v]) => v !== null).map(([k, v]) => `${k.padEnd(10)}  ${v}`).join('\n')];
    },
  },
  list: {
    options: { series: text, fy: text, status: text, csv: flag },
    run(seq, _, options) {
      const docs = seq.list(options);
      const columns = ['number', 'date', 'status', 'ref', 'voidReason'];
      return [docs, options.csv ? csv(docs, columns) : table(docs, columns)];
    },
  },
  report: {
    options: { from: text, to: text, csv: flag },
    run(seq, _, { from, to, csv: asCsv }) {
      if (!from || !to) throw new UsageError('report needs --from and --to');
      const runs = seq.report(from, to);
      const columns = ['series', 'from', 'to', 'total', 'cancelled', 'net'];
      return [runs, asCsv ? csv(runs, columns) : table(runs, columns)];
    },
  },
  audit: {
    run(seq) {
      const rows = seq.audit();
      const printable = rows.map((r) => ({ ...r, detail: JSON.stringify(r.detail) }));
      return [rows, table(printable, ['id', 'at', 'actor', 'action', 'series', 'number', 'detail'])];
    },
  },
  verify: {
    run(seq) {
      const result = seq.verify();
      if (!result.ok) process.exitCode = 1;
      const summary = result.ok
        ? `OK: ${result.documents} numbers, no gaps, ${result.auditRows} audit rows match`
        : `FAILED:\n${result.problems.map((p) => `  ${p}`).join('\n')}`;
      return [result, `${summary}\naudit head ${result.head}`];
    },
  },
  check: {
    args: ['NUMBER'],
    needsNoDatabase: true,
    run(_, [number]) {
      const result = checkNumber(number);
      if (!result.valid) process.exitCode = 1;
      const notes = [...result.problems, ...result.warnings.map((w) => `warning: ${w}`)];
      return [result, [`${number}: ${result.valid ? 'ok' : 'not valid'}`, ...notes.map((n) => `  ${n}`)].join('\n')];
    },
  },
};

function csv(rows, columns) {
  const cell = (column, value) => {
    let text = String(value ?? '');
    // ref and voidReason are free text a caller typed: keep a spreadsheet
    // from running a leading =, +, - or @ as a formula.
    if ((column === 'ref' || column === 'voidReason') && /^[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [columns.join(','), ...rows.map((row) => columns.map((c) => cell(c, row[c])).join(','))].join('\n');
}

function table(rows, columns) {
  if (rows.length === 0) return '(none)';
  const cells = [columns, ...rows.map((row) => columns.map((c) => String(row[c] ?? '')))];
  const widths = columns.map((_, i) => Math.max(...cells.map((line) => line[i].length)));
  return cells.map((line) => line.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd()).join('\n');
}

function loginName() {
  try {
    return userInfo().username;
  } catch {
    return 'unknown'; // containers can run as a uid with no passwd entry
  }
}

function main(argv) {
  if (argv.length === 0 || argv[0] === 'help' || argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP);
    return;
  }
  const name = argv[0] === 'series' ? argv.slice(0, 2).join(' ') : argv[0];
  if (!Object.hasOwn(COMMANDS, name)) throw new UsageError(`Unknown command: ${name}`);
  const command = COMMANDS[name];

  let parsed;
  try {
    parsed = parseArgs({
      args: argv.slice(name.split(' ').length),
      options: { ...GLOBAL, ...command.options },
      allowPositionals: true,
    });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const { values, positionals } = parsed;
  if (values.json && values.csv) throw new UsageError('use --json or --csv, not both');
  const wanted = command.args ?? [];
  if (positionals.length !== wanted.length) {
    throw new UsageError(`Usage: invoice-seq ${[name, ...wanted].join(' ')}`);
  }

  let seq;
  if (!command.needsNoDatabase) {
    seq = new InvoiceSeq(values.db ?? process.env.INVOICE_SEQ_DB ?? 'invoice-seq.db', {
      actor: values.actor ?? loginName(),
      mustExist: !command.creates,
    });
  }
  try {
    const [data, human] = command.run(seq, positionals, values);
    console.log(values.json ? JSON.stringify(data, null, 2) : human);
  } finally {
    seq?.close();
  }
}

process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error; // `list | head` closing early is fine
});

try {
  main(process.argv.slice(2));
} catch (error) {
  const usage = error instanceof UsageError;
  const expected = usage || error instanceof InvoiceSeqError || error.code === 'ERR_SQLITE_ERROR';
  if (!expected) throw error;
  console.error(`invoice-seq: ${error.message}${usage ? '\nRun invoice-seq --help' : ''}`);
  process.exitCode = usage ? 2 : 1;
}
