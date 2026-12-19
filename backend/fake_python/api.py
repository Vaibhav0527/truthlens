from fastapi import FastAPI
from pydantic import BaseModel
import os
import tempfile
import base64
import json
import re
from pathlib import Path
from typing import Optional

from fastapi import UploadFile, HTTPException, Form, Request
from fastapi.responses import StreamingResponse
from dotenv import load_dotenv
from news import daily_news
from news_intelligence import (
    cluster_articles,
    compare_coverage,
    compute_trending,
    extract_article_claims,
    generate_daily_briefing,
    recommend_articles,
)
from agent_pipeline import run_multi_agent_fact_check, stream_multi_agent_fact_check
from rag_store import rag_store
from job_manager import submit_job, get_job
from fastapi.middleware.cors import CORSMiddleware
from article import fetch_article, extract_html_article
from groq import Groq
from openai import OpenAI
from gtts import gTTS

# Import TruthLens Computer Vision Processing Engine
import cv_processor as cvp
from content_credentials import inspect_content_credentials

# Explicitly load .env from the backend/ directory (parent of fake_python/)
load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env", override=True)

app = FastAPI(title="TruthLens AI & Computer Vision Microservice")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ClaimRequest(BaseModel):
    claim: str

class UrlCheckRequest(BaseModel):
    url: str

@app.get("/news")
def news():
    return daily_news()


class NewsArticlesPayload(BaseModel):
    articles: list[dict] = []


class RecommendPayload(BaseModel):
    articles: list[dict] = []
    preferred_topics: list[str] = []
    history_texts: list[str] = []
    top_k: int = 15


class ExtractClaimsPayload(BaseModel):
    title: str = ""
    text: str = ""


@app.get("/news/clusters")
def get_news_clusters():
    feed = daily_news()
    return {"clusters": cluster_articles(feed.get("articles", [])), "updated": feed.get("updated", 0)}


@app.get("/news/trending")
def get_news_trending():
    feed = daily_news()
    return {"trending": compute_trending(feed.get("articles", [])), "updated": feed.get("updated", 0)}


@app.post("/news/briefing")
def post_news_briefing(payload: NewsArticlesPayload):
    articles = payload.articles or daily_news().get("articles", [])
    return generate_daily_briefing(articles)


@app.post("/news/compare")
def post_news_compare(payload: NewsArticlesPayload):
    return compare_coverage(payload.articles)


@app.post("/news/recommend")
def post_news_recommend(payload: RecommendPayload):
    articles = payload.articles or daily_news().get("articles", [])
    return {
        "articles": recommend_articles(
            articles,
            preferred_topics=payload.preferred_topics,
            history_texts=payload.history_texts,
            top_k=payload.top_k,
        )
    }


@app.post("/news/extract-claims")
def post_extract_claims(payload: ExtractClaimsPayload):
    return {"claims": extract_article_claims(payload.title, payload.text)}


groq_client = Groq() if os.getenv("GROQ_API_KEY") else None

openrouter_key = os.getenv("OPENROUTER_API_KEY")
if openrouter_key:
    openai_client = OpenAI(
        base_url="https://openrouter.ai/api/v1",
        api_key=openrouter_key,
    )
else:
    openai_client = None


# ─── FACT CHECK (MULTI-AGENT + HYBRID RAG) ─────────────────────────────────

@app.post("/fact-check")
def fact_check(request: ClaimRequest):
    try:
        return run_multi_agent_fact_check(request.claim)
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/fact-check/stream")
def fact_check_stream(request: ClaimRequest):
    try:
        return StreamingResponse(
            stream_multi_agent_fact_check(request.claim),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/health")
def health():
    return {"ok": True, "service": "truthsearch-ai", "rag_records": len(rag_store.records)}


def _authorize_job_request(request: Request) -> str:
    expected = os.getenv("INTERNAL_SERVICE_TOKEN", "").strip()
    if expected:
        provided = request.headers.get("x-service-token", "").strip()
        if provided != expected:
            raise HTTPException(status_code=401, detail="Unauthorized internal job request")
    return request.headers.get("x-user-id", "anonymous").strip() or "anonymous"


@app.post("/jobs/fact-check", status_code=202)
def enqueue_fact_check(request: ClaimRequest, raw_request: Request):
    user_id = _authorize_job_request(raw_request)
    return submit_job(
        "fact_check",
        request.claim,
        lambda: run_multi_agent_fact_check(request.claim),
        user_id=user_id,
        celery_task_name="tasks.fact_check",
        celery_args=(request.claim,),
    )


@app.post("/jobs/check-url", status_code=202)
def enqueue_check_url(request: UrlCheckRequest, raw_request: Request):
    user_id = _authorize_job_request(raw_request)
    return submit_job(
        "check_url",
        request.url,
        lambda: check_url(request),
        user_id=user_id,
        celery_task_name="tasks.check_url",
        celery_args=(request.url,),
    )


@app.get("/jobs/{job_id}")
def job_status(job_id: str, raw_request: Request):
    user_id = _authorize_job_request(raw_request)
    job = get_job(job_id, user_id=user_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@app.get("/rag/stats")
def rag_stats():
    return {"total_records": len(rag_store.records)}


@app.post("/check-url")
def check_url(request: UrlCheckRequest):
    url = (request.url or "").strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="URL must start with http:// or https://")
    try:
        try:
            html = fetch_article(url)
        except Exception:
            raise HTTPException(status_code=422, detail="Could not read this public article. Switch to Claim / Text to check the headline.")
        title, article_text = extract_html_article(html)
        if len(article_text) < 40:
            raise HTTPException(status_code=422, detail="Could not extract readable article text from URL.")
        excerpt = article_text[:450] + ("..." if len(article_text) > 450 else "")
        result = run_multi_agent_fact_check(f"Article Title: {title}\n\n{article_text[:3200]}")
        return {"url": url, "title": title, "excerpt": excerpt, "result": result}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"URL verification failed: {str(e)}")


@app.post("/check-document")
async def check_document(file: UploadFile):
    filename = file.filename or "document.txt"
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    text = ""
    if filename.lower().endswith(".pdf"):
        # Extract printable ASCII/UTF-8 text spans from PDF streams as lightweight fallback
        decoded = raw.decode("latin-1", errors="ignore")
        chunks = re.findall(r"\(([^()]{4,})\)", decoded)
        text = re.sub(r"\s+", " ", " ".join(chunks)).strip()
    else:
        text = raw.decode("utf-8", errors="ignore").strip()

    if len(text) < 20:
        raise HTTPException(status_code=422, detail="Could not extract sufficient readable text from document. Try .txt or .md.")

    excerpt = text[:450] + ("..." if len(text) > 450 else "")
    result = run_multi_agent_fact_check(text[:3500])
    return {"filename": filename, "char_count": len(text), "excerpt": excerpt, "result": result}


# ─── OCR & TEXT VERIFICATION (ENHANCED WITH CV PREPROCESSING) ─────────────────

@app.post("/ocr")
async def extract_text(
    file: UploadFile,
    cv_preprocess: str = Form(default="none")
):
    if not openai_client:
        raise HTTPException(status_code=500, detail="OpenRouter API key is not configured. Please add OPENROUTER_API_KEY to your .env file.")

    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")

    try:
        image_bytes = file.file.read()
        mime = file.content_type or "image/jpeg"

        # Apply Computer Vision preprocessing if requested
        cv_applied = False
        cv_metrics = {}
        if cv_preprocess and cv_preprocess != "none":
            try:
                img_bgr = cvp.decode_image_bytes(image_bytes)
                processed_bgr, cv_metrics, _ = cvp.process_image(img_bgr, cv_preprocess)
                img_b64 = cvp.encode_image_to_base64(processed_bgr, ".png")
                # Remove data URI prefix for OpenAI payload
                img_b64 = img_b64.split(",", 1)[-1]
                mime = "image/png"
                cv_applied = True
            except Exception as cv_err:
                # If CV fails, fallback gracefully to original bytes
                print(f"[Warning] CV Preprocess failed, falling back to original: {cv_err}")
                img_b64 = base64.b64encode(image_bytes).decode("utf-8")
        else:
            img_b64 = base64.b64encode(image_bytes).decode("utf-8")
            try:
                img_bgr = cvp.decode_image_bytes(image_bytes)
                cv_metrics = cvp.compute_image_metrics(img_bgr)
            except Exception:
                cv_metrics = {}

        # OCR using OpenRouter Vision
        response = openai_client.chat.completions.create(
            model="openai/gpt-4o-mini",
            temperature=0.1,
            max_tokens=1000,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": "Extract all readable text from this image. Output ONLY the extracted text. If there is no text, output nothing."},
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:{mime};base64,{img_b64}"
                            }
                        }
                    ]
                }
            ]
        )

        msg = response.choices[0].message if (response.choices and len(response.choices) > 0) else None
        text = (getattr(msg, "content", "") or "").strip()

        if not text:
            raise ValueError("No text could be extracted from the image.")

        result = run_multi_agent_fact_check(text)
        return {
            "extracted_text": text.strip(),
            "result": result,
            "cv_preprocessed": cv_applied,
            "cv_filter_used": cv_preprocess,
            "cv_metrics": cv_metrics
        }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── VOICE CHECK & TTS ────────────────────────────────────────────────────────

LANG_MAP = {
    "auto": None,
    "en": "en", "es": "es", "fr": "fr", "de": "de",
    "hi": "hi", "pt": "pt", "ru": "ru", "it": "it",
    "ja": "ja", "ko": "ko", "zh": "zh-CN", "ar": "ar",
    "tr": "tr", "nl": "nl", "pl": "pl", "sv": "sv",
    "ta": "ta", "te": "te", "bn": "bn", "ur": "ur",
}

WHISPER_LANGS = {
    "en": "en", "es": "es", "fr": "fr", "de": "de",
    "hi": "hi", "pt": "pt", "ru": "ru", "it": "it",
    "ja": "ja", "ko": "ko", "zh": "zh", "ar": "ar",
    "tr": "tr", "nl": "nl", "pl": "pl", "sv": "sv",
    "ta": "ta", "te": "te", "bn": "bn", "ur": "ur",
}

@app.post("/voice-check")
async def voice_check(file: UploadFile, language: str = Form(default="auto")):
    if groq_client is None:
        raise HTTPException(status_code=503, detail="Voice transcription is not configured.")
    """Accept audio, transcribe with Groq Whisper, fact-check, return TTS audio."""
    try:
        ext_map = {
            "audio/webm": ".webm",
            "audio/ogg": ".ogg",
            "audio/mp4": ".mp4",
            "audio/mpeg": ".mp3",
            "audio/wav": ".wav",
            "audio/x-wav": ".wav",
            "audio/mp3": ".mp3",
            "video/webm": ".webm",
        }
        ct = (file.content_type or "").split(";")[0].strip().lower()
        ext = ext_map.get(ct, "")
        if not ext and file.filename:
            ext = os.path.splitext(file.filename)[-1] or ".webm"
        if not ext:
            ext = ".webm"

        audio_bytes = file.file.read()
        tmp = tempfile.NamedTemporaryFile(suffix=ext, delete=False)
        tmp.write(audio_bytes)
        tmp.close()

        lang_code = language.strip().lower() if language else "auto"
        whisper_kwargs = {
            "model": "whisper-large-v3-turbo",
            "response_format": "verbose_json",
        }
        if lang_code != "auto" and lang_code in WHISPER_LANGS:
            whisper_kwargs["language"] = WHISPER_LANGS[lang_code]

        with open(tmp.name, "rb") as f:
            whisper_kwargs["file"] = (os.path.basename(tmp.name), f)
            transcription = groq_client.audio.transcriptions.create(**whisper_kwargs)
        os.unlink(tmp.name)

        if isinstance(transcription, str):
            transcribed_text = transcription.strip()
            detected_lang = lang_code if lang_code != "auto" else "en"
        else:
            transcribed_text = (getattr(transcription, "text", "") or "").strip()
            detected_lang = getattr(transcription, "language", None) or (lang_code if lang_code != "auto" else "en")

        if not transcribed_text:
            raise HTTPException(status_code=400, detail="Could not transcribe any speech from the audio.")

        result_dict = run_multi_agent_fact_check(transcribed_text)

        speech_text = f"{result_dict['verdict']}. {result_dict['explanation']}"

        tts_lang = "en"
        if lang_code != "auto" and lang_code in LANG_MAP and LANG_MAP[lang_code]:
            tts_lang = LANG_MAP[lang_code]
        elif detected_lang and detected_lang in LANG_MAP and LANG_MAP[detected_lang]:
            tts_lang = LANG_MAP[detected_lang]
        elif detected_lang:
            tts_lang = detected_lang

        try:
            tts = gTTS(text=speech_text, lang=tts_lang)
        except Exception:
            tts = gTTS(text=speech_text, lang="en")
            tts_lang = "en"

        tts_tmp = tempfile.NamedTemporaryFile(suffix=".mp3", delete=False)
        tts.save(tts_tmp.name)
        tts_tmp.close()

        with open(tts_tmp.name, "rb") as af:
            audio_b64 = base64.b64encode(af.read()).decode("utf-8")
        os.unlink(tts_tmp.name)

        return {
            "transcribed_text": transcribed_text,
            "result": result_dict,
            "audio_response": audio_b64,
            "detected_language": detected_lang,
            "tts_language": tts_lang,
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── AI IMAGE DETECTION (ENHANCED WITH CV FORENSICS) ─────────────────────────

IMAGE_AI_DETECTION_PROMPT = """You are an expert digital forensics analyst specializing in distinguishing AI-generated imagery (Midjourney, Stable Diffusion, DALL-E, Flux) from authentic photographs.

CRITICAL CALIBRATION - STRICTLY AVOID FALSE POSITIVES:
1. High-resolution photos from modern smartphones (iPhone, Samsung, Pixel) and DSLR/mirrorless cameras produce very crisp, clean, sharp images with minimal noise in good lighting. Do NOT classify a photo as "AI-Generated" simply because it looks high-quality, vibrant, well-lit, or professionally edited.
2. Real human subjects frequently have smooth skin, makeup, or studio rim lighting.
3. Classify as "AI-Generated" ONLY if you observe definitive generative synthesis flaws:
   - Anatomy/Geometry: Impossible finger joints, extra/missing digits, floating detached limbs, asymmetric teeth, malformed ears.
   - Eyes & Optics: Non-circular pupil shapes, mismatched corneal catchlights (reflections from different non-existent light sources in left vs right eye).
   - Text & Glyphs: Nonsensical, garbled pseudo-letters on signs, book covers, or logos.
   - Structural Coherence: Background objects melting together, architectural lines vanishing into impossible perspectives, hair blending into clothing fabric without individual strand boundaries.
   - Texture Transitions: Plastic or wax skin that abruptly meets sharp hair, surreal painterly textures pretending to be photos.
4. If the scene follows physical optical laws, coherent perspective, realistic textures, and anatomy, you MUST classify it as "Real Photograph".

You MUST respond with valid JSON only, no extra text. Use this exact structure:
{
  "verdict": "AI-Generated" or "Real Photograph" or "Uncertain",
  "confidence_percentage": <integer 0-100>,
  "detailed_reasoning": "<2-4 sentence summary of your analysis>",
  "visual_inconsistencies": ["<specific issue 1>", "<specific issue 2>", ...],
  "ai_generation_indicators": ["<indicator 1>", "<indicator 2>", ...]
}

If the image appears to be a real photograph, "visual_inconsistencies" should be an empty array, and "ai_generation_indicators" should be an empty array.
Respond ONLY with the JSON object."""


@app.post("/detect-ai-image")
async def detect_ai_image(file: UploadFile):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")

    try:
        image_bytes = file.file.read()
        mime = file.content_type or "image/jpeg"

        # ─── 1. CONTENT CREDENTIALS & GENERATIVE PROVENANCE PRE-CHECK ────────────────
        # Metadata can be edited and is not proof of origin.
        cred = inspect_content_credentials(image_bytes)
        img_b64 = base64.b64encode(image_bytes).decode("utf-8")

        # Run Complete Computer Vision Filter Forensics
        img_bgr = cvp.decode_image_bytes(image_bytes)
        cv_result = cvp.detect_ai_with_cv_filters(img_bgr)
        cv_result["content_credentials"] = cred
        forensic_data = cv_result["cv_forensics"]
        m = forensic_data["metrics"]

        # 2. If OpenAI / OpenRouter client is available, attempt multimodal vision analysis
        if openai_client:
            try:
                cv_forensic_summary = (
                    f"\n\nEMPIRICAL COMPUTER VISION FORENSIC MEASUREMENTS:\n"
                    f"- Image Resolution: {m['dimensions']} ({m['megapixels']} MP)\n"
                    f"- Laplacian Sharpness Variance: {m['sharpness_score']} ({m['sharpness_rating']})\n"
                    f"- Sensor Noise Residual (PRNU): {m['noise_estimate']} ({m['noise_rating']})\n"
                    f"- Error Level Analysis (ELA) Max Diff: {m['ela_max_diff']}, Mean: {m['ela_mean_diff']}\n"
                    f"- Shannon Texture Entropy: {m['entropy']}\n"
                    f"- CV Filter Inconsistencies: {'; '.join(cv_result['visual_inconsistencies']) if cv_result['visual_inconsistencies'] else 'None'}\n"
                    f"- CV Filter Indicators: {'; '.join(cv_result['ai_generation_indicators']) if cv_result['ai_generation_indicators'] else 'Authentic sensor patterns'}\n"
                    f"- Algorithmic Findings: {'; '.join(forensic_data['findings'])}\n"
                )

                response = openai_client.chat.completions.create(
                    model="openai/gpt-4o-mini",
                    temperature=0.1,
                    max_tokens=600,
                    messages=[
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": IMAGE_AI_DETECTION_PROMPT + cv_forensic_summary},
                                {
                                    "type": "image_url",
                                    "image_url": {
                                        "url": f"data:{mime};base64,{img_b64}"
                                    }
                                }
                            ]
                        }
                    ]
                )

                msg = response.choices[0].message if (response.choices and len(response.choices) > 0) else None
                raw = (getattr(msg, "content", "") or "").strip()
                match = re.search(r"\{[\s\S]*\}", raw)
                if match:
                    parsed = json.loads(match.group())
                    llm_verdict = parsed.get("verdict", cv_result["verdict"])

                    if llm_verdict == "Real Photograph":
                        return {
                            "verdict": "Real Photograph",
                            "confidence_percentage": int(parsed.get("confidence_percentage", 90)),
                            "detailed_reasoning": parsed.get("detailed_reasoning", "Physical reality analysis confirms coherent anatomy, authentic textures, and natural lighting of a real photograph."),
                            "visual_inconsistencies": parsed.get("visual_inconsistencies", []),
                            "ai_generation_indicators": [],
                            "content_credentials": cred,
                            "cv_forensics": forensic_data,
                            "detection_engine": "Hybrid (Multimodal LLM + OpenCV CV Filters)"
                        }
                    else:
                        llm_inconsistencies = parsed.get("visual_inconsistencies", [])
                        llm_indicators = parsed.get("ai_generation_indicators", [])
                        merged_inconsistencies = list(dict.fromkeys(llm_inconsistencies + cv_result["visual_inconsistencies"]))
                        merged_indicators = list(dict.fromkeys(llm_indicators + cv_result["ai_generation_indicators"]))

                        return {
                            "verdict": llm_verdict,
                            "confidence_percentage": int(parsed.get("confidence_percentage", cv_result["confidence_percentage"])),
                            "detailed_reasoning": parsed.get("detailed_reasoning", cv_result["detailed_reasoning"]),
                            "visual_inconsistencies": merged_inconsistencies,
                            "ai_generation_indicators": merged_indicators,
                            "content_credentials": cred,
                            "cv_forensics": forensic_data,
                            "detection_engine": "Hybrid (Multimodal LLM + OpenCV CV Filters)"
                        }
            except Exception as llm_err:
                print(f"[Notice] LLM call failed ({llm_err}). Falling back cleanly to pure Computer Vision Forensics.")

        # 3. Computer Vision Forensic Classifier result
        return cv_result

    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


# ─── DEDICATED COMPUTER VISION ENDPOINTS ──────────────────────────────────────

@app.get("/cv/filters-list")
def get_filters_list():
    """Retrieve all available CV filters categorized with descriptions and parameter guidelines."""
    categories = {}
    for k, v in cvp.FILTER_REGISTRY.items():
        cat = v["category"]
        if cat not in categories:
            categories[cat] = []
        categories[cat].append({
            "id": k,
            "name": v["name"],
            "description": v["desc"]
        })

    return {
        "total": len(cvp.FILTER_REGISTRY),
        "categories": categories,
        "filters": [
            {"id": k, "name": v["name"], "category": v["category"], "description": v["desc"]}
            for k, v in cvp.FILTER_REGISTRY.items()
        ]
    }


@app.post("/cv/apply-filter")
async def apply_cv_filter(
    file: UploadFile,
    filter_type: str = Form(...),
    params: str = Form(default="{}")
):
    """
    Process an uploaded image with a specified Computer Vision filter.
    Returns processed image (base64 data URI), quantitative metrics, and description.
    """
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image.")

    try:
        image_bytes = file.file.read()
        img_bgr = cvp.decode_image_bytes(image_bytes)

        parsed_params = {}
        if params:
            try:
                parsed_params = json.loads(params)
            except Exception:
                parsed_params = {}

        processed_img, metrics, desc = cvp.process_image(img_bgr, filter_type, parsed_params)

        # Choose appropriate encoding format
        ext = os.path.splitext(file.filename or "")[-1].lower()
        if ext not in [".jpg", ".jpeg", ".png", ".webp"]:
            ext = ".png" if filter_type in ["canny", "otsu", "adaptive_gaussian", "adaptive_mean", "binary_threshold"] else ".jpg"

        img_b64 = cvp.encode_image_to_base64(processed_img, ext)

        return {
            "success": True,
            "filter_type": filter_type,
            "description": desc,
            "image_data": img_b64,
            "metrics": metrics
        }
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/cv/forensic-suite")
async def run_cv_forensic_suite(file: UploadFile):
    """
    Run full multi-angle forensic examination:
    Error Level Analysis (ELA), 2D FFT Frequency Spectrum, High-Pass Noise Residual,
    Canny Edge Map, and Luminance JET Heatmap with calculated metrics.
    """
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image.")

    try:
        image_bytes = file.file.read()
        img_bgr = cvp.decode_image_bytes(image_bytes)
        suite_results = cvp.run_full_forensic_suite(img_bgr)
        return {
            "success": True,
            "data": suite_results
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/cv/preprocess-ocr")
async def cv_preprocess_for_ocr(file: UploadFile):
    """
    Optimal OCR Preparation Pipeline:
    Bilateral Denoise + CLAHE Local Contrast + Adaptive Gaussian Binarization.
    """
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image.")

    try:
        image_bytes = file.file.read()
        img_bgr = cvp.decode_image_bytes(image_bytes)
        processed = cvp.apply_preset_ocr(img_bgr)
        metrics = cvp.compute_image_metrics(processed)
        img_b64 = cvp.encode_image_to_base64(processed, ".png")
        return {
            "success": True,
            "image_data": img_b64,
            "metrics": metrics,
            "description": "Image enhanced with Bilateral Denoising, CLAHE contrast enhancement, and Adaptive Binarization."
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
