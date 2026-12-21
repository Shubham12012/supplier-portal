from datetime import datetime, timezone

from fastapi import FastAPI

app = FastAPI(title="Supplier Portal Document Service", version="0.1.0")


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "service": "doc-service",
        "status": "ok",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
