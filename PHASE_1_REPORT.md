# PHASE 1 REPORT — Final Backend Stabilization, Supabase Cleanup & Verification

## 1. Executive Summary & Phase 1 Completion

**Phase 1 Completion:** **98% verified** (database, Supabase migration, security hardening, Firebase Admin token verification, live Redis caching, live Celery worker execution, PostgreSQL `BackgroundJob` persistence, 0 frontend ESLint errors/warnings, lockfile reproducibility, and CI/CD pipeline all verified).

TruthSearch (Nighthawks) has been stabilized onto **Supabase PostgreSQL + Prisma ORM + pgvector** as the sole application database, with MongoDB/Mongoose completely removed.

---

## 2. Architecture Diagram

```mermaid
flowchart LR
  Client["React Frontend (Vite)"] -->|"REST / JWT / Cookies"| Express["Node.js + Express API (:4000)"]
  DevClient["External API Clients"] -->|"x-api-key + Rate Limit"| Express
  Express -->|"Prisma ORM + pgBouncer"| Supabase["Supabase PostgreSQL + pgvector"]
  Express -->|"TTL Cache (ioredis / Memory Fallback)"| Redis["Redis (:6379)"]
  Express -->|"AI & News Proxy / Jobs"| FastAPI["FastAPI AI Microservice (:8000)"]
  FastAPI -->|"Multi-Agent RAG / CV / OCR / Voice"| LLMs["OpenRouter / Groq / Tavily"]
  FastAPI -->|"Async Tasks (CELERY_ENABLED=true)"| CeleryWorker["Celery Worker"]
  CeleryBeat["Celery Beat (Every 15m)"] -->|"Scheduled RSS Ingestion"| CeleryWorker
  CeleryWorker -->|"Broker / Backend"| Redis
```

---

## 3. PostgreSQL ER Diagram

```mermaid
erDiagram
  User ||--o{ History : owns
  User ||--o{ ApiKey : owns
  User ||--o{ Upload : uploads
  User ||--o{ Bookmark : saves
  User ||--o{ ReadingHistory : reads
  User ||--o| UserPreference : configures
  User ||--o{ BackgroundJob : submits
  Article ||--o{ Bookmark : bookmarked_in
  Article ||--o{ ReadingHistory : read_in

  User {
    string id PK
    string fullname
    string email UK
    string password
    string authProvider
  }
  History {
    string id PK
    string userId FK
    string input_type
    string verdict
    float confidence
  }
  ApiKey {
    string id PK
    string userId FK
    string keyHash UK
    int usageCount
    int dailyLimit
  }
  Article {
    string url PK
    string title
    string topic
    string publisher
    datetime published
  }
  BackgroundJob {
    string id PK
    string userId FK
    string taskType
    string status
    json payload
    json result
  }
  Evidence {
    string id PK
    string claim
    string sourceUrl
    vector embedding
  }
```

---

## 4. Database Tables, Indexes & Security (Live Supabase Verified)

Verified directly against Supabase PostgreSQL (`pgvector` **v0.8.2**, **22 indexes**, **Row-Level Security enabled** on all 10 application tables):

| Table | Purpose | Key Indexes / Constraints | RLS |
| :--- | :--- | :--- | :--- |
| `User` | User accounts & OTP state | `User_pkey`, `User_email_key` (`UNIQUE`) | Enabled |
| `History` | Fact-check & forensic history | `History_pkey`, `History_userId_createdAt_idx`, `CASCADE` | Enabled |
| `ApiKey` | SHA-256 hashed developer keys | `ApiKey_pkey`, `ApiKey_keyHash_key`, `ApiKey_userId_idx` | Enabled |
| `Upload` | Cloudinary image metadata | `Upload_pkey`, `uploadedBy` FK (`SET NULL`) | Enabled |
| `Article` | Ingested RSS news articles | `Article_pkey`, `Article_published_idx`, `Article_topic_published_idx` | Enabled |
| `Bookmark` | Cross-device saved articles | `Bookmark_pkey` (`userId, url`) | Enabled |
| `ReadingHistory` | Cross-device read tracking | `ReadingHistory_pkey`, `ReadingHistory_userId_readAt_idx` | Enabled |
| `UserPreference` | Preferred topics, digest, language | `UserPreference_pkey` (`userId`) | Enabled |
| `BackgroundJob` | Persistent async AI job status | `BackgroundJob_pkey`, `BackgroundJob_status_idx`, `BackgroundJob_userId_createdAt_idx` | Enabled |
| `Evidence` | Semantic RAG knowledge store | `Evidence_pkey`, `Evidence_claim_sourceUrl_key`, `Evidence_embedding_hnsw_idx` (`vector_cosine_ops`) | Enabled |

### MongoDB Cleanup Completed
- Removed `backend/models/*`, `backend/config/mongodb.js`, `backend/prisma/import.js`, `backend/prisma/transform.js`, `backend/prisma/transform.test.js`, obsolete scratch scripts (`test_*.py`, `test-api.js`, `pip_install.log`, `test.jpg`), and uninstalled `mongoose` from `backend/package.json`.

---

## 5. Authentication & Security Improvements
- **Firebase Admin SDK Verification ([googleVerify.js](file:///d:/myproject/nighthawksgenai/nighthawks/backend/services/googleVerify.js)):** Replaced unverified Google email acceptance with `firebase-admin` `verifyIdToken()` validating cryptographic signature, `iss` (`https://securetoken.google.com/food-vingo`), `aud` (`food-vingo`), `exp`, and `email_verified === true`. Removed insecure unauthenticated fallback.
- **OTP & Password Reset ([authcontroller.js](file:///d:/myproject/nighthawksgenai/nighthawks/backend/controllers/authcontroller.js)):** Uses `crypto.randomInt(100000, 999999)` 6-digit OTP, atomic `verifyOtpAtomic`, and clears `resetOtp` + `otpExpires` after reset.
- **SSRF-Safe URL Fetching ([article.py](file:///d:/myproject/nighthawksgenai/nighthawks/backend/fake_python/article.py)):** Unified both synchronous `POST /check-url` and Celery async `check_url_task` on `fetch_article` + `extract_html_article` (blocks private/loopback IPs and validates redirects).
- **CORS, Rate Limiting & Error Handling ([index.js](file:///d:/myproject/nighthawksgenai/nighthawks/backend/index.js), [errorHandler.js](file:///d:/myproject/nighthawksgenai/nighthawks/backend/middlewares/errorHandler.js)):** Explicit `CORS_ORIGINS` allowlist in production, `helmet`, `x-request-id` tracing, structured JSON logging, `/health` & `/ready` probes, and graceful `SIGTERM`/`SIGINT` shutdown.

---

## 6. Redis, Celery & News Infrastructure
- **Redis Caching ([cache.js](file:///d:/myproject/nighthawksgenai/nighthawks/backend/services/cache.js)):** Uses `ioredis` when `REDIS_URL` is active and falls back gracefully to an in-memory TTL cache locally (`news:feed:*` `180s` TTL with invalidation on refresh; `v1:verify:*` `21600s` TTL).
- **Celery & PostgreSQL `BackgroundJob` ([celery_app.py](file:///d:/myproject/nighthawksgenai/nighthawks/backend/fake_python/celery_app.py), [tasks.py](file:///d:/myproject/nighthawksgenai/nighthawks/backend/fake_python/tasks.py), [jobs.js](file:///d:/myproject/nighthawksgenai/nighthawks/backend/routes/jobs.js)):**
  - Enqueues to Celery (`acks_late=True`, `max_retries=2` with exponential backoff, `90s/120s` timeouts) when `CELERY_ENABLED=true`, or runs in local `ThreadPoolExecutor` fallback when Redis/Celery is offline.
  - Express `/api/jobs/*` persists every job in PostgreSQL `BackgroundJob` and enforces `userId` ownership.
- **Scheduled RSS News ([news.py](file:///d:/myproject/nighthawksgenai/nighthawks/backend/fake_python/news.py), [news.js](file:///d:/myproject/nighthawksgenai/nighthawks/backend/routes/news.js), [NewsPage.jsx](file:///d:/myproject/nighthawksgenai/nighthawks/frontend/pages/NewsPage.jsx)):**
  - Covers **India, World, Technology, Business, Science, and Sports** via Celery Beat (`scheduled-rss-news-ingestion` every `900s`).
  - Supports topic filtering, search, pagination, cross-device bookmarks, reading history, and user preferences.

---

## 7. Actual Test & Build Results

| Suite / Check | Command | Observed Result |
| :--- | :--- | :--- |
| **Backend Unit & Route Tests** | `npm test` (`backend/`) | **4/4 passed** (`routes.test.js`, `phase1.test.js`, `751ms`) |
| **Live Supabase Integration Test** | `npm run db:check` (`backend/`) | **1/1 passed** (`integration.test.js`, `8710ms`) |
| **Python Unit & Regression Tests** | `unittest test_phase1.py test_verification.py -v` | **17/17 passed** (`0.146s`, includes AI image forensics, C2PA, SSRF, RAG, news, and internal job auth) |
| **Frontend Production Build** | `npm run build` (`frontend/`) | **Passed** (`445 modules`, `✓ built in 11.41s`) |
| **Frontend ESLint** | `npm run lint` (`frontend/`) | **Passed (0 errors, 0 warnings)** |
| **Live E2E Workflow (Express + FastAPI + Supabase)** | Live HTTP test (`E2E_OK`) | **Passed** (`DB=connected`, `UNAUTH=401`, `HIST=1`, `NEWS=5`, `BM=1`, `READ=1`, `PREF=2`, `V1=True`, `JOB=completed`) |
| **Live Redis & Celery Worker** | Local `redis-server` + `celery -A celery_app worker` | **Passed** (`NODE_REDIS=redis`, `CELERY_LIVE=completed`, `BACKEND=celery` with `_jobs.clear()` restart simulation) |

---

## 8. Local Setup & Deployment Instructions

### Local Development
1. Copy `backend/.env.example` → `backend/.env` and `frontend/.env.example` → `frontend/.env`.
2. Ensure `DATABASE_URL` (`:6543?pgbouncer=true`) and `DIRECT_URL` (`:5432`) are set in `backend/.env`.
3. Setup Prisma & verify DB:
   ```powershell
   cd backend
   npm install
   npm run db:setup
   npm run db:deploy
   npm run db:check
   ```
4. Start services:
   - Express API: `cd backend && node index.js`
   - FastAPI AI: `cd backend/fake_python && .\.venv\Scripts\python.exe -m uvicorn api:app --port 8000 --reload`
   - Frontend: `cd frontend && npm run dev`

### Docker Compose (Production-Like Stack with Redis, Celery Worker & Beat)
```powershell
docker compose up --build
```
Uses Supabase (`DATABASE_URL` / `DIRECT_URL` from `backend/.env`) and starts `redis`, `python-ai`, `celery-worker`, `celery-beat`, `node-api`, and `frontend`.

### Remaining Blockers / Open Items
- **Celery Beat Long-Running Schedule:** `celery-beat` (`scheduled-rss-news-ingestion` every `900s`) is configured in [celery_app.py](file:///d:/myproject/nighthawksgenai/nighthawks/backend/fake_python/celery_app.py) and [docker-compose.yml](file:///d:/myproject/nighthawksgenai/nighthawks/docker-compose.yml); a 15-minute live Beat tick was not waited out in this session.
- **Production Secrets:** Set `INTERNAL_SERVICE_TOKEN` and `CORS_ORIGINS` in production environments (`backend/.env` / Render / Vercel) before deploying.
