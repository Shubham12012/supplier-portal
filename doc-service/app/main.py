from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile

from app.extractor import extract_workbook

app = FastAPI(title="Supplier Portal Document Service", version="0.2.0")

# In-memory job store for Part C prototype.
# Production (Part B) replaces this with a durable queue (Redis/RabbitMQ + worker pool).
JOBS: dict[str, dict[str, Any]] = {}


def _run_extraction(job_id: str, file_bytes: bytes, expected_currency: str) -> None:
    job = JOBS[job_id]
    job["status"] = "processing"
    try:
        result = extract_workbook(file_bytes, expected_currency=expected_currency)
        job["status"] = "completed"
        job["result"] = result
    except Exception as exc:  # pragma: no cover - defensive guard for corrupt files
        job["status"] = "failed"
        job["error"] = str(exc)
    finally:
        job["updated_at"] = datetime.now(timezone.utc).isoformat()


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "service": "doc-service",
        "status": "ok",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/extract", status_code=202)
async def submit_extraction(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    expected_currency: str = Form("USD"),
) -> dict[str, Any]:
    filename = file.filename or "upload.xlsx"
    if not filename.lower().endswith(".xlsx"):
        raise HTTPException(status_code=400, detail="Only .xlsx workbooks are supported")

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    job_id = str(uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()
    JOBS[job_id] = {
        "job_id": job_id,
        "filename": filename,
        "expected_currency": expected_currency.strip().upper(),
        "status": "pending",
        "created_at": now_iso,
        "updated_at": now_iso,
    }

    background_tasks.add_task(_run_extraction, job_id, file_bytes, expected_currency)
    return {
        "job_id": job_id,
        "status": "pending",
        "filename": filename,
    }


@app.get("/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    job = JOBS.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return job
