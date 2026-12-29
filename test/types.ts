// Type-check with tsc --strict --noEmit --module nodenext --target es2022 test/types.ts
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { InvoiceSeq, InvoiceSeqError, checkNumber, financialYear, indiaDate } from 'invoice-seq';
import type { InvoiceDocument, ReportRow } from 'invoice-seq';

const db = new DatabaseSync(':memory:');
const now = () => new Date('2026-04-04T00:00:00Z');
const book = new InvoiceSeq(db, { actor: 'test', now });
const day = indiaDate(now());
const fy = financialYear(day);
const series = book.addSeries('INV', 'INV/{FY}/{SEQ}', { start: 5, startFy: fy });
const saved: InvoiceDocument[] = [];
const doc = book.issue('INV', { date: day, ref: 'a' }, entry => { saved.push(entry); });
assert.equal(doc.number, series.first);
assert.equal(saved[0].number, doc.number);
assert.equal(doc.reused, false);
assert.equal(checkNumber(doc.number).valid, true);
const cancelled = book.void(doc.number, 'duplicate');
assert.equal(cancelled.voidReason.toUpperCase(), 'DUPLICATE');
const report: ReportRow[] = book.report(day, day);
assert.equal(report[0].cancelled, 1);
assert.equal(book.list({ fy, status: 'void' }).length, 1);
assert.equal(book.series()[0].start, 5);
assert.equal(book.get(doc.number).status, 'void');
assert.equal(book.audit().length, book.verify().auditRows);
assert.throws(() => book.get('missing'), (e: unknown) => e instanceof InvoiceSeqError && e.code === 'NOT_FOUND');
book.close();
db.close();

// The public API rejects an async save, and only the return value includes reused.
function checkTypesOnly(seq: InvoiceSeq) {
  // @ts-expect-error a Promise would outlive the transaction
  seq.issue('INV', {}, async () => {});
  // @ts-expect-error only issued and void are document statuses
  seq.list({ status: 'deleted' });
  // @ts-expect-error get() does not include issue's retry flag
  seq.get('INV/2627/1').reused;
}
