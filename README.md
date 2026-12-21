# Supplier Portal

Working prototype for the Supplier Portal (Part C): Express + TypeScript + MongoDB API, Python FastAPI document service, and React + TypeScript + React Three Fiber front end.

> **Status:** Day 1 skeleton only (health checks and Docker Compose wiring). Authentication, workflow rules, document extraction, and 3D viewer are coming next.

## Structure

```text
supplier-portal/
├── docker-compose.yml
├── .env.example
├── backend/       # Node.js, Express, TypeScript, Mongoose
├── doc-service/   # Python, FastAPI, openpyxl, rapidfuzz
├── frontend/      # React, Vite, TypeScript (R3F to be added in C3)
└── samples/       # Excel templates, sample quotes, and 3D glTF model
```

## Quick Start

```bash
cp .env.example .env
docker compose up --build
```

- Front end: http://localhost:3000
- Backend health check: http://localhost:4000/api/health
- MongoDB and `doc-service` stay on the internal Docker network; the backend checks both in `/api/health`.

## Click Count (RFQ List → Sent RFQ)

_To be measured and documented once C3 is implemented._

## 3D Model Measurements

_To be measured and documented once C3 is implemented._

## AI Tool Usage

_To be updated as the project progresses (aligned with Part A)._
