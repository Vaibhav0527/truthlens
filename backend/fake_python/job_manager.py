import hashlib
import os
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from typing import Any, Callable

_executor = ThreadPoolExecutor(max_workers=4)
_jobs: dict[str, dict[str, Any]] = {}
_dedup: dict[str, str] = {}
_lock = Lock()
JOB_TTL_SECONDS = 3600


def _purge_expired():
    now = time.time()
    expired = [jid for jid, j in _jobs.items() if now - j["updated_at"] > JOB_TTL_SECONDS]
    for jid in expired:
        j = _jobs.pop(jid, None)
        if j and j.get("dedup_key") in _dedup and _dedup[j["dedup_key"]] == jid:
            _dedup.pop(j["dedup_key"], None)


def submit_job(
    task_type: str,
    dedup_input: str,
    fn: Callable[[], Any],
    user_id: str = "anonymous",
    celery_task_name: str | None = None,
    celery_args: tuple = (),
) -> dict[str, Any]:
    owner = str(user_id or "anonymous")
    dedup_key = f"{owner}:{task_type}:{hashlib.sha256(dedup_input.strip().lower().encode()).hexdigest()}"
    with _lock:
        _purge_expired()
        existing_id = _dedup.get(dedup_key)
        if existing_id and existing_id in _jobs and _jobs[existing_id]["status"] in ("queued", "running", "completed"):
            return {**_jobs[existing_id], "deduplicated": True}

        job_id = str(uuid.uuid4())
        now = time.time()
        _jobs[job_id] = {
            "job_id": job_id,
            "user_id": owner,
            "task_type": task_type,
            "status": "queued",
            "result": None,
            "error": None,
            "dedup_key": dedup_key,
            "created_at": now,
            "updated_at": now,
            "backend": "local-executor",
        }
        _dedup[dedup_key] = job_id

    if os.getenv("CELERY_ENABLED", "false").lower() == "true" and celery_task_name:
        try:
            from celery_app import celery_app
            async_res = celery_app.send_task(celery_task_name, args=list(celery_args), task_id=job_id)
            with _lock:
                _jobs[job_id]["backend"] = "celery"
                _jobs[job_id]["celery_id"] = async_res.id
            return {**_jobs[job_id], "deduplicated": False}
        except Exception:
            pass

    def _run():
        with _lock:
            _jobs[job_id]["status"] = "running"
            _jobs[job_id]["updated_at"] = time.time()
        try:
            res = fn()
            with _lock:
                _jobs[job_id]["status"] = "completed"
                _jobs[job_id]["result"] = res
                _jobs[job_id]["updated_at"] = time.time()
        except Exception as exc:
            with _lock:
                _jobs[job_id]["status"] = "failed"
                _jobs[job_id]["error"] = str(exc)
                _jobs[job_id]["updated_at"] = time.time()

    _executor.submit(_run)
    return {**_jobs[job_id], "deduplicated": False}


def get_job(job_id: str, user_id: str | None = None) -> dict[str, Any] | None:
    with _lock:
        job = _jobs.get(job_id)

    if job and user_id is not None and job.get("user_id") != str(user_id):
        return None

    # Always check Celery result backend when enabled so jobs survive FastAPI restarts
    if os.getenv("CELERY_ENABLED", "false").lower() == "true" and (not job or job.get("backend") == "celery"):
        try:
            from celery.result import AsyncResult
            from celery_app import celery_app
            res = AsyncResult(job_id, app=celery_app)
            state_map = {
                "PENDING": "queued",
                "STARTED": "running",
                "RETRY": "running",
                "SUCCESS": "completed",
                "FAILURE": "failed",
            }
            return {
                **(job or {"job_id": job_id, "task_type": "celery", "backend": "celery"}),
                "status": state_map.get(res.state, "queued"),
                "result": res.result if res.successful() else None,
                "error": str(res.result) if res.failed() else None,
            }
        except Exception:
            pass

    return dict(job) if job else None
