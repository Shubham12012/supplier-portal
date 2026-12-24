from pathlib import Path
import time

from fastapi.testclient import TestClient

from app.extractor import extract_workbook
from app.main import app

SAMPLES_DIR = Path(__file__).resolve().parent.parent.parent / "samples"


def test_clean_sample_has_no_flags() -> None:
    data = (SAMPLES_DIR / "sample_clean.xlsx").read_bytes()
    result = extract_workbook(data, expected_currency="USD")

    assert result["has_flags"] is False
    assert result["flag_count"] == 0
    assert result["unmapped_columns"] == []
    assert len(result["rows"]) == 1

    fields = result["rows"][0]["fields"]
    assert fields["material"]["value"] == 42.5
    assert fields["total_unit_price"]["value"] == 108.0
    assert fields["currency"]["value"] == "USD"
    assert fields["total_unit_price"]["confidence"] == 1.0


def test_renamed_reordered_sample_maps_all_fields_and_keeps_unknown_column() -> None:
    data = (SAMPLES_DIR / "sample_renamed_reordered.xlsx").read_bytes()
    result = extract_workbook(data, expected_currency="USD")

    assert result["unmapped_columns"] == ["Supplier Notes"]
    assert len(result["rows"]) == 1

    fields = result["rows"][0]["fields"]
    assert fields["part_number"]["value"] == "BRK-2040-REV-A"
    assert fields["material"]["value"] == 44.0
    assert fields["material"]["source_header"] == "Raw Material"
    assert fields["process"]["value"] == 29.0
    assert fields["overhead"]["value"] == 12.5
    assert fields["tooling"]["value"] == 9.5
    assert fields["logistics"]["value"] == 6.5
    assert fields["margin"]["value"] == 10.5
    assert fields["total_unit_price"]["value"] == 112.0
    assert fields["currency"]["value"] == "USD"
    # Renamed headers explain why they were mapped
    assert "Raw Material" in (fields["material"]["reason"] or "")


def test_missing_and_currency_mismatch_sample_flags_expected_fields() -> None:
    data = (SAMPLES_DIR / "sample_missing_inconsistent.xlsx").read_bytes()
    result = extract_workbook(data, expected_currency="USD")

    assert result["has_flags"] is True
    fields = result["rows"][0]["fields"]

    assert fields["tooling"]["flagged"] is True
    assert "Missing value" in (fields["tooling"]["reason"] or "")
    assert fields["logistics"]["flagged"] is True
    assert "Missing value" in (fields["logistics"]["reason"] or "")
    assert fields["currency"]["flagged"] is True
    assert "EUR" in (fields["currency"]["reason"] or "")


def test_total_mismatch_sample_flags_total_unit_price() -> None:
    data = (SAMPLES_DIR / "sample_total_mismatch.xlsx").read_bytes()
    result = extract_workbook(data, expected_currency="USD")

    assert result["has_flags"] is True
    fields = result["rows"][0]["fields"]

    assert fields["total_unit_price"]["flagged"] is True
    assert "does not match sum of parts 108.00" in (fields["total_unit_price"]["reason"] or "")


def test_background_extract_endpoint_completes() -> None:
    client = TestClient(app)
    data = (SAMPLES_DIR / "sample_clean.xlsx").read_bytes()

    response = client.post(
        "/extract",
        files={
            "file": (
                "sample_clean.xlsx",
                data,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
        data={"expected_currency": "USD"},
    )
    assert response.status_code == 202
    job_id = response.json()["job_id"]

    # Poll until the background task completes
    for _ in range(20):
        status_resp = client.get(f"/jobs/{job_id}")
        assert status_resp.status_code == 200
        body = status_resp.json()
        if body["status"] == "completed":
            assert body["result"]["has_flags"] is False
            return
        time.sleep(0.05)

    raise AssertionError("Background job did not complete in time")
