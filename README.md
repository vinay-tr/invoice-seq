# invoice-seq

Invoice and receipt numbers for Indian GST that never skip and never repeat, even when several processes bill at once.

It is for developers whose billing script, shop app or back office needs a proper number series: restarting every 1 April, within the 16-character limit, with cancelled invoices accounted for. It is a command-line tool and a Node library. The data is one SQLite file. There are no dependencies and it makes no network calls.

```console
$ invoice-seq series add INV 'INV/{FY}/{SEQ:4}'
Added INV. First number: INV/2026-27/0001. Room for 9999 per year.

$ invoice-seq next INV --date 2026-03-31
INV/2025-26/0001
$ invoice-seq next INV --date 2026-04-01
INV/2026-27/0001
$ invoice-seq next INV --date 2026-04-02 --ref order-118
INV/2026-27/0002

$ invoice-seq void INV/2026-27/0001 --reason 'wrong customer'
INV/2026-27/0001 is void: wrong customer
$ invoice-seq next INV --date 2026-04-03
INV/2026-27/0003

$ invoice-seq report --from 2026-04-01 --to 2026-04-30
series  from              to                total  cancelled  net
INV     INV/2026-27/0001  INV/2026-27/0003  3      1          2

$ invoice-seq verify
OK: 4 numbers, no gaps, 6 audit rows match
audit head 7dbde0975288484bff730b5ec1708c01b1b133d1c60be1ead6ee4c86a04dc3fb
```

(Your audit head will differ, because it covers the time and your login name.)

## Install and run

You need Node 24 or newer, which has SQLite built in.

```sh
git clone https://github.com/vinay-tr/invoice-seq.git
cd invoice-seq
npm test
node bin/invoice-seq.js series add INV 'INV/{FY}/{SEQ:4}'
node bin/invoice-seq.js next INV
```

There is nothing to `npm install` first. To type `invoice-seq` as in the examples, run `npm link` in this folder, or use `alias invoice-seq="node $PWD/bin/invoice-seq.js"`.

The book is saved in `./invoice-seq.db`. Choose another place with `--db FILE` or the `INVOICE_SEQ_DB` variable.

## Examples

### 1. From any language or shell script

`next` prints only the number. Pass your order id as `--ref`, and a retry after a timeout or crash returns the same number instead of using up a new one.

```sh
number=$(node bin/invoice-seq.js next INV --ref "order-$ORDER_ID")
```

Every command also takes `--json`.

Run the [Python example](examples/save-with-cli.py) with `python3 examples/save-with-cli.py`. It saves one invoice as JSON and voids the number for an abandoned order. The database and invoice are in a temporary directory that is removed on exit.

### 2. Save the number and the invoice together, in Node

If your invoices are in SQLite too, give invoice-seq your connection. The callback runs in the same transaction as the number, so if your insert fails the number is released.

```js
const seq = new InvoiceSeq(db, { actor: 'billing' });

const { number } = seq.issue('INV', { ref: 'order-118' }, (doc) => {
  db.prepare('INSERT INTO invoices VALUES (?, ?, ?)').run(doc.number, customer, paise);
});
```

The complete version runs with `node examples/save-with-invoice.js`:

```console
INV/2026-27/0001
refused: CHECK constraint failed: paise > 0
INV/2026-27/0002
```

### 3. Several series, and switching over mid-year

```sh
node bin/invoice-seq.js series add RECEIPT 'RC/{FY}/{SEQ:5}'
node bin/invoice-seq.js series add SHOP2 'S2/{FY2}/{SEQ:4}' --start 313
```

`--start 313` carries on from an old bill book that ended at 312. It applies to the current financial year only, and the next April starts at 1.

| Token | Becomes |
|---|---|
| `{FY}` | `2026-27` |
| `{FY2}` | `26-27` |
| `{FY4}` | `2627` |
| `{SEQ}`, `{SEQ:4}` | `7`, `0007` |

A format needs one year token and one sequence token. The rest may be letters, digits, `/` and `-`. A format that cannot fit in 16 characters is refused when you add it.

Run `node bin/invoice-seq.js --help` for all commands.

## Why it exists

`MAX(number) + 1` gives two customers the same number when two requests arrive together. Database auto-increment avoids that, but leaves holes when an insert fails. Rule 46(b) of the CGST Rules asks for "a consecutive serial number not exceeding sixteen characters, in one or multiple series", using letters, numerals, hyphen and slash, "unique for a financial year".

invoice-seq takes SQLite's write lock before it reads the last number, and records the new number in the same transaction. The tests run 8 processes against one file with failing saves mixed in, and kill a process in the middle of issuing a number.

### How it differs from similar tools

These are good, and may suit you better:

- [django-sequences](https://github.com/aaugustin/django-sequences): mature gapless counters for Django. Formatting, the April reset and voids are up to you.
- [php-invoice-number](https://github.com/asimcreative/php-invoice-number): race-safe numbers with a configurable fiscal year for PHP and Laravel. **Use this if you are on PHP** and do not need voids or an audit log.
- [pg-gapless](https://github.com/mnevfel/pg-gapless): gapless numbers for Node when your invoices are in PostgreSQL.
- [sequent](https://github.com/zkrebbekx/sequent): formatting and reset rules for Go. You supply the storage.
- [gst-invoice-helper](https://github.com/SamruddhBorker/gst-invoice-helper): a small Python app that makes the whole GST invoice, with April-March numbering and cancellation.

invoice-seq does only the numbering, and keeps a record of it: every number is stored with its status, voids need a reason, the report has the columns of GSTR-1 table 13 (documents issued), and `verify` checks the lot for gaps and edits.

## Gotchas

- **With the command line, a number is used once it is printed.** If your script then fails to save the invoice, retry with the same `--ref`, or void the number. Only the Node callback (example 2) ties the two together.
- **"Gapless" means every number is accounted for.** A void number stays in the book as void and is never issued again.
- **Dates are Indian dates**, whatever timezone the server uses. Future dates are refused. A date earlier than the latest one in that series and year needs `--allow-backdate`.
- **A 31 March invoice entered in April** gets the next number of the old year. Pass `--date 2026-03-31`.
- **A series cannot be edited or deleted.** Add a new one instead.
- **Use one database per GSTIN.** A number can appear only once in a file, ignoring upper and lower case, because [GSTR-1 and the e-invoice portal ignore case too](https://taxguru.in/goods-and-service-tax/gst-advisory-case-sensitivity-irn-generation.html).
- **The audit log shows tampering, it does not prevent it.** Triggers block edits, and `verify` finds edits made around them. Someone who can write to the file and knows how it works could rebuild the whole log. Note the `audit head` somewhere else from time to time: `invoice-seq audit --json` must still contain that hash later.
- **Do not put the file on a network drive.** SQLite depends on file locks, which are often unreliable there. For several servers, use a database server and one of the tools above.
- **The audit log stores your login name** unless you pass `--actor`.
- **E-invoicing:** the portal rejects numbers starting with `0`, `/` or `-`, although rule 46 allows them. `invoice-seq check NUMBER` warns about this.
- This is software, not tax advice. Check your numbering with your accountant.

## License

MIT, see [LICENSE](LICENSE). To contribute, read [CONTRIBUTING.md](CONTRIBUTING.md).
