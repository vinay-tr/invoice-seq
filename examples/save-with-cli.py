"""Run with python3 examples/save-with-cli.py and Node 24 or newer."""

import json
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory

CLI = Path(__file__).resolve().parents[1] / "bin" / "invoice-seq.js"


def invoice_seq(book, *args):
    return check_output(["node", CLI, *args, "--db", book], text=True).strip()


with TemporaryDirectory() as directory:
    book = Path(directory) / "numbers.db"
    invoice_seq(book, "series", "add", "INV", "INV/{FY}/{SEQ:4}")

    # If saving fails, retry with the same book and --ref to get the same number.
    number = invoice_seq(book, "next", "INV", "--ref", "order-118")
    invoice = {"number": number, "customer": "Asha Traders", "paise": 118000}
    (Path(directory) / "order-118.json").write_text(json.dumps(invoice), encoding="utf-8")
    print("Saved", number)

    # The customer abandons a different order after its number was issued.
    abandoned = invoice_seq(book, "next", "INV", "--ref", "order-119")
    print(invoice_seq(book, "void", abandoned, "--reason", "Customer cancelled"))
