# Supplier Portal (Part C)

Full-stack prototype for the Vehicle Manufacturer Supplier Portal assessment:

- **Backend (`backend/`):** Node.js, Express, TypeScript, MongoDB (Mongoose), JWT auth, Socket.IO real-time updates, Jest tests.
- **Document Service (`doc-service/`):** Python 3.12, FastAPI, `openpyxl`, `rapidfuzz`, background extraction, `pytest` tests.
- **Frontend (`frontend/`):** React 18, TypeScript, Vite, Tailwind CSS v4 + daisyUI v5 (`corporate` theme), React Router (lazy-loaded routes), Three.js / React Three Fiber (lazy-loaded on click, with WebGL fallback).

## Quick Start (One Command)

```bash
docker compose up --build
```

Then open **http://localhost:3000** in your browser.

- On startup, the backend connects to MongoDB, **automatically runs the idempotent seed**, starts the 24h reminder / auto-close deadline job, and initializes Socket.IO.
- MongoDB (`27017`) and `doc-service` (`8000`) stay on the internal Docker network; Nginx proxies `/api/` and `/socket.io/` from port `3000` to `backend:4000`.
- First-time builds also create the `mongo_data` and `uploads_data` Docker volumes.

To stop containers (keeping data): `docker compose down`  
To stop and reset all data cleanly: `docker compose down -v`

## Demo Accounts

All seeded accounts share the password **`Password123!`**. Quick-fill buttons are also on the login screen.

| Role | Email | Supplier / Initial State |
|---|---|---|
| `buyer` | `buyer@portal.example` | Internal (Alice Buyer) |
| `manager` | `manager@portal.example` | Internal (Marcus Manager) |
| `supplier` | `supplier.candidate@apex.example` | Apex Precision Parts (`Candidate`) |
| `supplier` | `supplier.approved@kuroda.example` | Kuroda Automotive (`Approved`) |
| `supplier` | `supplier.active@bharat.example` | Bharat Forgeworks (`Active`) |
| `supplier` | `supplier.blocked@nordic.example` | Nordic Castings AB (`Blocked`) |

## Key Features Implemented

- **RBAC & Supplier Isolation:** Server-side JWT + role middleware (`buyer`, `manager`, `supplier`). A central `canAccessSupplier()` guard and route-level scoping ensure suppliers can never read or modify another supplier's RFQs, bid lists, quotes, uploaded files, awards, 3D comment threads, or live notifications.
- **Supplier State Machine:** `Candidate → Approved → Active`, `Blocked` from any non-blocked state, and `Blocked → Candidate` for re-assessment. Manual `Approved → Active` is blocked on the API—suppliers become `Active` only when an award is approved. Supplier codes use `SUP-<COUNTRY>-<last 6 chars of _id>` with a sparse unique index.
- **RFQ Lifecycle & Deadline Job:** `draft → approved → sent → closed`, bid-list rule (`Approved` or `Active` only), past-deadline guard, 24h reminder + auto-close background job logged to `AuditLog` as `system`, and a clearly labeled **Test Clock** sidebar widget (`+24h`, `+7d`, `Reset`) for demo testing.
- **Excel Extraction & Multi-Row Quotes:** Blank template download (`GET /api/quotes/template`), stage-before-upload confirmation, background processing via FastAPI `doc-service`, fuzzy header mapping (`rapidfuzz`), validation for missing/invalid/negative values, total mismatches, and currency mismatches. Every row in the workbook is extracted and compared side by side.
- **Buyer Review & Revision Checklist:** Raw automated extraction flags stay internal to buyer/manager. Buyers can download the original uploaded `.xlsx`, fix extracted values in place (preserving `originalValue`), and send a checklist **Request Revision** back to the supplier. Supplier re-uploads are locked while awaiting review or during award approval.
- **Award Shortlist & Share-of-Business Split:** Buyer shortlists `(supplier, row)` bids into a cart-like box; manager assigns share percentages summing to **100%** (e.g. `60/40`, `25/25/50`) and approves or rejects. Winning `Approved` suppliers automatically transition to `Active`, and each winner sees only its own award share.
- **Live Updates & Notifications (Plus):** Socket.IO authenticates via JWT and isolates sockets into `role:buyer`, `role:manager`, or `supplier:<supplierId>` rooms. Persistent notification bell + instant refresh of comparison grids and upload status without reloading.
- **3D Part Viewer & Isolated Pins:** Lazy-loaded React Three Fiber viewer (split out of the initial JS bundle) with orbit, zoom, Fit to View, Section cut slider, Exploded view slider, loading progress indicator, WebGL-disabled fallback card, and surface-anchored comment pins with nested replies isolated per supplier thread.
- **Append-Only Audit Log:** Every state change, approval, quote submission/revision, field correction, revision request, award decision, and system deadline action is logged and readable by `manager` only.

## Sample Excel Files (`samples/`)

| File | Purpose |
|---|---|
| `cost_breakdown_template.xlsx` | Blank template (also downloadable inside the portal) |
| `sample_clean.xlsx` | Valid values, exact total (`108.00`), matching currency (`USD`) |
| `sample_renamed_reordered.xlsx` | Renamed & re-ordered columns + extra `Supplier Notes` column kept unmapped |
| `sample_missing_inconsistent.xlsx` | Missing `tooling` & `logistics`, currency mismatch (`EUR` vs `USD`) |
| `sample_total_mismatch.xlsx` | Complete parts summing to `108.00` vs stated total `125.00` |

## Click Count: RFQ List → Sent RFQ

Buyer path from `/rfqs` to a sent RFQ is 5 clicks: New RFQ (1), select supplier (2), Create RFQ (3, opens the RFQ page), Send RFQ (4), confirm Send (5). The manager's bid-list approval is a separate user and takes 2 clicks (Approve RFQ, confirm). Login and switching users are not counted.

## 3D Model Details & Measurements

- **Source:** [`GearboxAssy.glb`](https://github.com/KhronosGroup/glTF-Sample-Models/tree/main/2.0/GearboxAssy) from `KhronosGroup/glTF-Sample-Models` (bundled at `frontend/public/models/part.glb`).
- **License / Attribution:** Sample model provided by Khronos Group (`glTF-Sample-Models`, CC BY 4.0 / Khronos sample asset terms).
- **Exact Asset Stats:**
  - File size: **4.96 MB** (`4,958,788` bytes)
  - Meshes: **42** | Scene nodes: **118**
  - Unique mesh triangles (GLB accessors): **409,264**
  - Rendered scene-graph triangles (with reused/instanced meshes): **646,064**
- **Bundle Split (`vite build`):**
  - Initial app shell (`index`): **245.78 kB** (`80.38 kB` gzip)
  - Route chunks: `1.91 kB` – `42.36 kB` (lazy-loaded via `React.lazy`)
  - 3D viewer chunk (`PartViewer3D`): **1,016.34 kB** (`275.65 kB` gzip, loaded only on click)
- **Test Hardware:** `Intel(R) Core(TM) i5-8250U CPU @ 1.60GHz`, `15 GiB RAM`, integrated graphics.
- **Measured Runtime (localhost):**
  - Scene mount / setup time: **~14 ms** (browser-cached asset; initial download of 4.96 MB depends on link speed)
  - Frame rate: **58–60 fps** (mostly steady **60 fps**)

## Differences from Part A

- **Built beyond plan:** Socket.IO live updates, share-of-business split award, section and exploded 3D views, notification bell.
- **Not built:** second language / `react-i18next`, model optimisation, local AI for scanned PDFs (designed in Part B).
- **Test clock note:** The test clock is in memory and resets when the backend restarts.

## Security Notes

`JWT_SECRET` has a dev default; change it outside local use. Uploads are limited to `.xlsx`, 30 MB, with a content check.

## Running Tests

**Backend (Jest — state machine, bid-list rule, supplier isolation & RBAC):**
```bash
cd backend
npm install
npm test
```

**Python Document Service (`pytest` — all Excel samples + background job API):**
```bash
cd doc-service && pip install -r requirements.txt && python -m pytest
```

Or run via Docker:
```bash
docker run --rm -v "$PWD":/workspace -w /workspace/doc-service supplier-portal-doc-service python -m pytest -v
```

## AI Tool Usage

Consistent with Part A:
- **Claude:** Reviewing the assessment brief, clarifying workflow edge cases, and drafting the Part A implementation plan.
- **Antigravity CLI:** Scaffolding boilerplate, drafting controllers/components/tests, debugging Docker/TypeScript issues, and assisting with documentation. Every design choice (MVC layout, keeping parser flags internal to buyers, revision checklist, multi-row quote comparison, award shortlist & split, upload lock rule, lazy loading routes & 3D viewer, WebGL fallback, past-deadline validation) was reviewed and steered interactively, and verified with `tsc --noEmit`, `vite build`, Jest, `pytest`, and a clean `docker compose -f docker-compose.yml up --build` smoke test.
