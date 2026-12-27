# QR Menu: multi-restaurant table ordering (SaaS)

React + FastAPI + MongoDB. Each restaurant signs up and gets its own menu, tables, QR codes,
kitchen screen, bills and sales report.

## Run locally
Needs MongoDB (local or a free MongoDB Atlas cluster).

    cd backend
    python -m venv .venv && source .venv/bin/activate
    pip install -r requirements.txt
    cp .env.example .env          # fill MONGO_URI, SECRET_KEY, PLATFORM_ADMIN_KEY
    uvicorn main:app --reload --host 0.0.0.0

    cd frontend
    npm install
    npm run dev -- --host

Open http://localhost:5173/register. For phone testing, open the dashboard using your computer's
Wi-Fi IP (http://192.168.x.x:5173) so the QR codes point to that address.

## Deploy
1. **MongoDB Atlas:** create a cluster and copy its connection string.
2. **Backend (Render):** root `backend`, build `pip install -r requirements.txt`, start
   `uvicorn main:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips='*'`.
   Set the variables from `.env.example`; `ALLOWED_ORIGINS` = your frontend URL (no trailing slash).
3. **Frontend (Vercel):** root `frontend`, set `VITE_API_URL` = backend URL.

Run a **single** backend instance (live updates are held in memory). Use a paid/always-on plan for
real restaurants; a sleeping free server delays the first order. Print QR codes only after the
final domain is set.

## Pages
| Page | Who |
|---|---|
| `/register`, `/login` | Restaurant owner |
| `/staff` | Kitchen, bills, menu, report, QR codes, settings |
| `/r/<restaurant>/t/<secret>` | Customer (from the table QR) |
| `/admin` | You: extend or suspend restaurants (needs `PLATFORM_ADMIN_KEY`) |

## Tests
    cd backend && pip install -r requirements-dev.txt && pytest
