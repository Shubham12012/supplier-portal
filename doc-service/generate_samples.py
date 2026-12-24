"""Generate the cost breakdown template and three sample .xlsx files in ../samples/."""

from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

SAMPLES_DIR = Path(__file__).resolve().parent.parent / "samples"

TEMPLATE_HEADERS = [
    "part_number",
    "material",
    "process",
    "overhead",
    "tooling",
    "logistics",
    "margin",
    "total_unit_price",
    "currency",
]


def _save_workbook(filename: str, headers: list[str], rows: list[list[object]]) -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "Cost Breakdown"

    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)

    for row in rows:
        ws.append(row)

    out_path = SAMPLES_DIR / filename
    wb.save(out_path)
    print(f"Created {out_path}")


def main() -> None:
    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)

    # 0. Blank template
    _save_workbook("cost_breakdown_template.xlsx", TEMPLATE_HEADERS, [])

    # 1. Clean sample (matches template, exact total, matches RFQ currency USD)
    _save_workbook(
        "sample_clean.xlsx",
        TEMPLATE_HEADERS,
        [["BRK-2040-REV-A", 42.50, 28.00, 12.00, 9.50, 6.00, 10.00, 108.00, "USD"]],
    )

    # 2. Renamed & re-ordered columns (with one extra unknown column preserved)
    _save_workbook(
        "sample_renamed_reordered.xlsx",
        [
            "Curr",
            "Total Cost",
            "Part No",
            "Raw Material",
            "Freight",
            "Manufacturing",
            "Profit Margin",
            "Factory OH",
            "Tool Cost",
            "Supplier Notes",
        ],
        [["USD", 112.00, "BRK-2040-REV-A", 44.00, 6.50, 29.00, 10.50, 12.50, 9.50, "Lead time 6 weeks"]],
    )

    # 3. Missing values (logistics & tooling blank), wrong total, wrong currency (EUR vs USD)
    _save_workbook(
        "sample_missing_inconsistent.xlsx",
        TEMPLATE_HEADERS,
        [["BRK-2040-REV-A", 45.00, 30.00, 15.00, None, None, 10.00, 120.00, "EUR"]],
    )

    # 4. Complete component rows with a total that does not match the sum (108.00 vs 125.00)
    _save_workbook(
        "sample_total_mismatch.xlsx",
        TEMPLATE_HEADERS,
        [["BRK-2040-REV-A", 42.50, 28.00, 12.00, 9.50, 6.00, 10.00, 125.00, "USD"]],
    )


if __name__ == "__main__":
    main()
