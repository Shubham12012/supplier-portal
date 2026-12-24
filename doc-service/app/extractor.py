from __future__ import annotations

from io import BytesIO
from typing import Any

from openpyxl import load_workbook
from rapidfuzz import fuzz, process

COMPONENT_FIELDS = ["material", "process", "overhead", "tooling", "logistics", "margin"]
NUMERIC_FIELDS = [*COMPONENT_FIELDS, "total_unit_price"]
STANDARD_FIELDS = ["part_number", *NUMERIC_FIELDS, "currency"]

# Known header variations for each standard template column.
HEADER_ALIASES: dict[str, list[str]] = {
    "part_number": ["part_number", "part number", "part no", "part#", "part", "sku", "item"],
    "material": ["material", "raw material", "material cost", "mat cost", "mat"],
    "process": ["process", "manufacturing", "machining", "process cost", "conversion", "labor"],
    "overhead": ["overhead", "factory oh", "factory overhead", "oh", "indirect cost"],
    "tooling": ["tooling", "tool cost", "mold cost", "mold", "fixture"],
    "logistics": ["logistics", "freight", "shipping", "delivery", "transport"],
    "margin": ["margin", "profit", "profit margin", "markup"],
    "total_unit_price": [
        "total_unit_price",
        "total unit price",
        "unit price",
        "total cost",
        "total price",
        "total",
    ],
    "currency": ["currency", "curr", "ccy", "curr code"],
}

# Build a flat lookup list for rapidfuzz matching: alias -> canonical field name
_ALIAS_TO_FIELD: dict[str, str] = {}
for field_name, aliases in HEADER_ALIASES.items():
    for alias in aliases:
        _ALIAS_TO_FIELD[alias] = field_name

_ALL_ALIASES = list(_ALIAS_TO_FIELD.keys())


def _normalize(text: str) -> str:
    return " ".join(text.strip().lower().replace("_", " ").replace("-", " ").split())


def match_header(raw_header: str) -> tuple[str, float, bool] | None:
    """
    Map a spreadsheet column header to a standard field name.
    Returns (field_name, confidence_0_to_1, was_renamed) or None if unknown.
    """
    cleaned = _normalize(raw_header)
    if not cleaned:
        return None

    # 1. Exact canonical match (e.g. "Material" -> "material")
    canonical_clean = cleaned.replace(" ", "_")
    if canonical_clean in STANDARD_FIELDS:
        return canonical_clean, 1.0, False

    # 2. Exact alias match (e.g. "Raw Material" -> "material")
    if cleaned in _ALIAS_TO_FIELD:
        return _ALIAS_TO_FIELD[cleaned], 0.95, True

    # 3. Fuzzy match via rapidfuzz for typos / slightly different wording
    best = process.extractOne(cleaned, _ALL_ALIASES, scorer=fuzz.WRatio, score_cutoff=75)
    if best is None:
        return None

    matched_alias, score, _ = best
    return _ALIAS_TO_FIELD[matched_alias], round(score / 100, 2), True


def _parse_number(raw: Any) -> float | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        return round(float(raw), 4)
    if isinstance(raw, str):
        cleaned = raw.strip().replace(",", "")
        if not cleaned:
            return None
        try:
            return round(float(cleaned), 4)
        except ValueError:
            return None
    return None


def extract_workbook(file_bytes: bytes, expected_currency: str = "USD") -> dict[str, Any]:
    """
    Extract cost breakdown rows from an .xlsx file, map renamed/re-ordered columns,
    and validate missing values, total mismatches, and currency mismatches.
    """
    wb = load_workbook(filename=BytesIO(file_bytes), data_only=True)
    ws = wb.active
    expected_ccy = expected_currency.strip().upper()

    # Find the first non-empty row as the header row.
    header_row_idx: int | None = None
    raw_headers: list[str] = []
    for row_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
        if any(cell is not None and str(cell).strip() != "" for cell in row):
            header_row_idx = row_idx
            raw_headers = [str(cell).strip() if cell is not None else "" for cell in row]
            break

    if header_row_idx is None:
        raise ValueError("Workbook is empty — no header row found")

    # Map column index -> field metadata
    col_to_field: dict[int, dict[str, Any]] = {}
    mapped_fields: dict[str, dict[str, Any]] = {}
    unmapped_columns: list[str] = []

    for col_idx, raw_header in enumerate(raw_headers):
        if not raw_header:
            continue
        match = match_header(raw_header)
        if match is None:
            unmapped_columns.append(raw_header)
            continue

        field_name, confidence, renamed = match
        if field_name in mapped_fields:
            # Keep the first match; record duplicates as unmapped so nothing is silently overwritten.
            unmapped_columns.append(raw_header)
            continue

        info = {
            "field": field_name,
            "source_header": raw_header,
            "confidence": confidence,
            "renamed": renamed,
        }
        col_to_field[col_idx] = info
        mapped_fields[field_name] = info

    rows: list[dict[str, Any]] = []
    total_flags = 0

    for row in ws.iter_rows(min_row=header_row_idx + 1, values_only=True):
        if not any(cell is not None and str(cell).strip() != "" for cell in row):
            continue

        fields_out: dict[str, dict[str, Any]] = {}

        for field_name in STANDARD_FIELDS:
            meta = mapped_fields.get(field_name)
            if meta is None:
                fields_out[field_name] = {
                    "value": None,
                    "original_value": None,
                    "source_header": None,
                    "confidence": 0.0,
                    "flagged": True,
                    "reason": f"Column '{field_name}' not found in workbook",
                }
                continue

            col_idx = next(i for i, m in col_to_field.items() if m["field"] == field_name)
            raw_val = row[col_idx] if col_idx < len(row) else None
            reasons: list[str] = []
            confidence = meta["confidence"]
            flagged = False

            if meta["renamed"]:
                reasons.append(f"Mapped from renamed column '{meta['source_header']}'")
                if confidence < 0.95:
                    flagged = True

            if field_name in NUMERIC_FIELDS:
                parsed = _parse_number(raw_val)
                if raw_val is None or str(raw_val).strip() == "":
                    value: Any = None
                    confidence = 0.0
                    flagged = True
                    reasons.append("Missing value")
                elif parsed is None:
                    value = None
                    confidence = 0.0
                    flagged = True
                    reasons.append(f"Invalid numeric value: '{raw_val}'")
                elif parsed < 0:
                    value = parsed
                    confidence = min(confidence, 0.5)
                    flagged = True
                    reasons.append("Negative cost value")
                else:
                    value = parsed
            elif field_name == "currency":
                text = str(raw_val).strip().upper() if raw_val is not None else ""
                if not text:
                    value = None
                    confidence = 0.0
                    flagged = True
                    reasons.append("Missing currency")
                else:
                    value = text
                    if text != expected_ccy:
                        flagged = True
                        confidence = min(confidence, 0.5)
                        reasons.append(
                            f"Currency '{text}' differs from RFQ currency '{expected_ccy}'"
                        )
            else:
                text = str(raw_val).strip() if raw_val is not None else ""
                if not text:
                    value = None
                    confidence = 0.0
                    flagged = True
                    reasons.append("Missing part number")
                else:
                    value = text

            fields_out[field_name] = {
                "value": value,
                "original_value": raw_val,
                "source_header": meta["source_header"],
                "confidence": confidence,
                "flagged": flagged,
                "reason": "; ".join(reasons) if reasons else None,
            }

        # Validate total_unit_price == sum(component fields)
        component_values = [fields_out[f]["value"] for f in COMPONENT_FIELDS]
        total_val = fields_out["total_unit_price"]["value"]
        if total_val is not None and all(v is not None for v in component_values):
            expected_total = round(sum(component_values), 2)
            if abs(expected_total - total_val) > 0.01:
                existing_reason = fields_out["total_unit_price"]["reason"]
                mismatch_msg = (
                    f"Total {total_val:.2f} does not match sum of parts {expected_total:.2f}"
                )
                fields_out["total_unit_price"]["flagged"] = True
                fields_out["total_unit_price"]["confidence"] = min(
                    fields_out["total_unit_price"]["confidence"], 0.4
                )
                fields_out["total_unit_price"]["reason"] = (
                    f"{existing_reason}; {mismatch_msg}" if existing_reason else mismatch_msg
                )

        row_flags = sum(1 for f in fields_out.values() if f["flagged"])
        total_flags += row_flags

        rows.append(
            {
                "part_number": fields_out["part_number"]["value"],
                "fields": fields_out,
                "flag_count": row_flags,
            }
        )

    return {
        "sheet_name": ws.title,
        "expected_currency": expected_ccy,
        "header_mapping": list(mapped_fields.values()),
        "unmapped_columns": unmapped_columns,
        "rows": rows,
        "has_flags": total_flags > 0,
        "flag_count": total_flags,
    }
