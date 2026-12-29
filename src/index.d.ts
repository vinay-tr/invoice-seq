import type { DatabaseSync } from 'node:sqlite';

export function indiaDate(now?: Date): string;
export function financialYear(date: string): string;
export function checkNumber(number: string): {
  valid: boolean;
  problems: string[];
  warnings: string[];
};

export class InvoiceSeqError extends Error {
  constructor(code: string, message: string);
  code: string;
}

export interface Series {
  name: string;
  format: string;
  start: number;
  startFy: string;
  capacity: number;
}

interface DocumentFields {
  number: string;
  series: string;
  fy: string;
  seq: number;
  date: string;
  ref: string | null;
  issuedAt: string;
}

export interface IssuedDocument extends DocumentFields {
  status: 'issued';
  voidedAt: null;
  voidReason: null;
}

export interface VoidedDocument extends DocumentFields {
  status: 'void';
  voidedAt: string;
  voidReason: string;
}

export type InvoiceDocument = IssuedDocument | VoidedDocument;

export interface ReportRow {
  series: string;
  from: string;
  to: string;
  total: number;
  cancelled: number;
  net: number;
}

export type AuditEntry = {
  id: number;
  at: string;
  actor: string;
  series: string;
  hash: string;
} & (
  | { action: 'series.add'; number: null; detail: { format: string; start: number; startFy: string } }
  | { action: 'issue'; number: string; detail: { fy: string; seq: number; date: string; ref: string | null } }
  | { action: 'void'; number: string; detail: { reason: string } }
);

export interface IssueOptions {
  date?: string;
  ref?: string;
  allowBackdate?: boolean;
}

export class InvoiceSeq {
  constructor(database: string | DatabaseSync, options?: {
    actor?: string;
    mustExist?: boolean;
    timeout?: number;
    now?: () => Date;
  });
  close(): void;
  addSeries(name: string, format: string, options?: { start?: number; startFy?: string }): Series & { first: string };
  series(): Series[];
  /** A synchronous save runs in the transaction, only when allocating a new number. */
  issue<T = void>(
    seriesName: string,
    options?: IssueOptions,
    save?: (document: IssuedDocument) => T extends PromiseLike<unknown> ? never : T
  ): IssuedDocument & { reused: boolean };
  void(number: string, reason: string): VoidedDocument;
  get(number: string): InvoiceDocument;
  list(filters?: { series?: string; fy?: string; status?: InvoiceDocument['status'] }): InvoiceDocument[];
  report(from: string, to: string): ReportRow[];
  audit(): AuditEntry[];
  verify(): { ok: boolean; problems: string[]; documents: number; auditRows: number; head: string };
}
