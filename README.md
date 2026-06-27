# TruthSearch (Nighthawks)

TruthSearch is a full-stack, AI-powered application designed to verify facts, analyze images, transcribe and fact-check audio, and detect AI-generated media. The project combines a modern React frontend with a dual-backend architecture (Node.js for user management and a Python FastAPI backend for heavy AI workloads).

## Daily news and verification

Open /news for BBC News and The Hindu summaries. GET /news refreshes on demand every
15 minutes. Each server process can retain a feed for 24 hours during outages.
Stories older than 48 hours leave the feed. Signed-in bookmarks sync through PostgreSQL. Guest saves stay local.
Full articles open at the publisher. Fact-check article pre-fills the URL.
Switch to Claim / Text to check the headline alone.

For local development set VITE_SERVER_URL=http://localhost:8000 and
VITE_BACKEND_URL=http://localhost:4000 in frontend/.env.local. News requires
outbound HTTPS but no model key. Verification needs TAVILY_API_KEY and either
GROQ_API_KEY or OPENROUTER_API_KEY in backend/.env. Voice requires Groq.

TF-IDF matches suggest alternate searches. Generated verdicts never enter the
evidence store. Cited URLs must occur in the search results for that claim.
This checks provenance only. Check the article for support. Confidence is a
model estimate. Image heuristics have no measured real-world accuracy.

Run python -B -m unittest test_verification from backend/fake_python after
installing requirements in a Python 3.12 virtual environment.

## Features

- **Fact-Checking Engine**: Submit claims and get evidence-backed verdicts powered by advanced LLMs (Groq, OpenRouter, Gemini).
- **OCR Fact-Checking**: Upload images containing text (e.g., screenshots, documents). The app extracts text using OpenRouter Vision and verifies the claims automatically.
- **Voice Check & TTS**: Upload audio files or record voice snippets. The app transcribes speech using Whisper, fact-checks the transcription, and responds via Text-to-Speech (TTS) in multiple languages.
- **AI Image Detection & Digital Forensics**: Upload an image to receive a detailed digital forensics analysis indicating if the image was AI-generated, including empirical CV measurements (Laplacian sharpness, ELA compression discrepancies, PRNU sensor noise) and visual inconsistency breakdowns.
- **TruthVision Computer Vision Filter Studio**: Interactive image processing suite powered by OpenCV and NumPy with 29+ spatial filters, frequency Fourier transforms (2D FFT), Error Level Analysis (ELA), edge detection (Canny, Sobel, Laplacian), adaptive binarization, and real-time Before/After split comparison.
- **OCR Preprocessing Pipeline**: Preprocess noisy or low-contrast images with Bilateral Denoising, CLAHE contrast enhancement, and Adaptive Gaussian thresholding to dramatically boost OCR accuracy.
- **User Authentication**: Secure JWT-based authentication and user profiles powered by Node.js and PostgreSQL.

## Tech Stack

### Frontend
- **React.js (Vite)**
- **Tailwind CSS & Framer Motion** (Styling and Animations)
- **Redux Toolkit** (State Management)
- **Firebase** (Additional integrations)

### Backend (Node.js)
- **Express.js**
- **Supabase PostgreSQL & Prisma** (Database)
- **Cloudinary** (Media storage)
- **JSON Web Tokens (JWT)** (Authentication)

### AI Microservice (Python FastAPI)
- **FastAPI**
- **Groq & OpenAI/OpenRouter APIs** (LLM & Whisper integrations)
- **Google Gemini API**
- **gTTS** (Google Text-to-Speech)
- **Tesseract OCR**

---

## Local Development Setup

### 1. Clone the repository
```bash
git clone https://github.com/Vaibhav0527/truthsearch.git
cd truthsearch
```

### 2. Node.js Backend Setup
```bash
cd backend
npm install
```
Create a `.env` file in the `backend/` directory:
```env
PORT=4000
DATABASE_URL=postgresql://postgres.PROJECT:URL_ENCODED_PASSWORD@SESSION_POOLER_HOST:5432/postgres?sslmode=require
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_key
CLOUDINARY_API_SECRET=your_cloudinary_secret
JWT_SECRET=your_jwt_secret
```
Use Node 22.20 or newer. Provide the session pooler URL for a dedicated
Supabase database in backend/.env. Keep the existing JWT_SECRET. Never put the
database password in a frontend variable. Use the table owner for setup and
the server connection. The app uses its existing JWT login, not Supabase Auth.

From backend, install and generate Prisma, apply migrations once and check
relations inside a rolled-back test transaction.

```sh
npm run db:setup
npm run db:deploy
npm run db:check
```

For a one-time MongoDB transfer keep MONGODB_URI temporarily and set MONGO_DATABASE
if different from prescripto. Back up first and pause old writers. Run
`npm run db:preview` for read-only checks, then `npm run db:import` for the
transactional copy. Only empty user, history, upload and API key tables are
accepted. Compare counts and check an existing login and report before cutover.
The importer keeps IDs and password hashes and invalidates pending password resets.
It loads the source into memory and is intended for small datasets. Remove Mongo
credentials after verification. MongoDB remains unchanged. Before accepting new
writes you can revert to the previous app and original database. After cutover,
reconcile any new writes before reverting.

News uses GET /api/news on Express and authenticated GET, PUT and DELETE
/api/news/bookmarks. The Python service supplies the feeds. The Evidence table
reserves 384-dimensional pgvector storage. No embeddings are generated yet.
For Docker run docker compose --env-file backend/.env up --build after deployment.

Run the Node.js backend:
```bash
npm run dev
```

### 3. Python AI Backend Setup
In a new terminal window, navigate to the `backend/fake_python/` directory (or use the provided batch script).
```bash
cd backend/fake_python
python -m venv .venv

# On Windows:
.venv\Scripts\activate
# On Mac/Linux:
source .venv/bin/activate

pip install -r requirements.txt
```
Update your `backend/.env` file to include your AI API keys:
```env
GROQ_API_KEY=your_groq_key
OPENROUTER_API_KEY=your_openrouter_key
GEMINI_API_KEY=your_gemini_key
TESSERACT_PATH="C:\Program Files\Tesseract-OCR\tesseract.exe" # Adjust for your OS
```
Run the Python FastAPI server:
```bash
# Or simply run the root `start_python_backend.bat` script on Windows
uvicorn api:app --port 8000 --reload
```

### 4. Frontend Setup
In a new terminal window, navigate to the `frontend/` directory.
```bash
cd frontend
npm install
```
Create a `.env` file in the `frontend/` directory to point to your local backend servers:
```env
VITE_SERVER_URL=http://localhost:8000
VITE_BACKEND_URL=http://localhost:4000
```
Run the Vite development server:
```bash
npm run dev
```

## Endpoints Overview

- **Node API (`:4000`)**: Handles `/api/auth`, `/api/user`, `/api/history`, and media uploads `/api/u`.
- **Python API (`:8000`)**: 
  - `POST /fact-check` - Verify a text claim.
  - `POST /ocr` - Extract text from an image with optional CV preprocessing and fact-check it.
  - `POST /voice-check` - Transcribe audio, fact-check, and return a TTS MP3.
  - `POST /detect-ai-image` - Analyze an image for AI-generation artifacts using empirical CV forensics & LLM vision.
  - `GET /cv/filters-list` - List all 29 available Computer Vision filters categorized with descriptions.
  - `POST /cv/apply-filter` - Apply any OpenCV spatial, edge, threshold, or forensic filter with custom parameter tuning.
  - `POST /cv/forensic-suite` - Generate a complete 5-map forensic suite (ELA, FFT spectrum, PRNU noise, Canny edges, JET heatmap).
  - `POST /cv/preprocess-ocr` - Run optimal OCR preparation pipeline (Bilateral Denoise + CLAHE + Adaptive Gaussian Binarize).

## License
ISC 
