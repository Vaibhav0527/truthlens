"""
Test AI image detection accuracy - Real vs AI-generated image simulation.
Checks for false positives on real photos and true positives on AI-like images.
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent / "fake_python"))
from cv_processor import detect_ai_with_cv_filters
import numpy as np
import cv2

PASS = 0
FAIL = 0

def test(label, img_bgr, expected_verdict_contains):
    global PASS, FAIL
    _, buf = cv2.imencode('.jpg', img_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    r = detect_ai_with_cv_filters(buf.tobytes())
    sc = r.get('forensic_scores', {})
    verdict = r["verdict"]
    conf = r["confidence_percentage"]
    hard = sc.get("hard_anomalies", "?")
    real = sc.get("real_indicators", "?")
    score = sc.get("ai_score", "?")

    ok = expected_verdict_contains.lower() in verdict.lower()
    status = "PASS" if ok else "FAIL"
    if ok:
        PASS += 1
    else:
        FAIL += 1
    print(f"[{status}] {label}")
    print(f"       Verdict: {verdict} ({conf}%) | hard={hard} real={real} ai_score={score}")
    if not ok:
        print(f"       EXPECTED contains: '{expected_verdict_contains}'")
    print()

# --- REAL PHOTO SIMULATIONS (expect 'Real') ---

# 1. Natural scene with sensor noise
real = np.random.normal(128, 20, (512, 512, 3)).clip(0, 255).astype(np.uint8)
test("Real photo - natural sensor noise", real, "real")

# 2. Portrait with realistic skin + noise
portrait = np.zeros((512, 512, 3), dtype=np.uint8)
cv2.circle(portrait, (256, 256), 160, (200, 180, 170), -1)
noise = np.random.normal(0, 12, portrait.shape).astype(np.int16)
portrait = np.clip(portrait.astype(np.int16) + noise, 0, 255).astype(np.uint8)
test("Real photo - portrait with noise", portrait, "real")

# 3. High contrast landscape (sunset-style)
hc_real = np.zeros((512, 512, 3), np.uint8)
hc_real[:256, :] = np.random.normal(200, 18, (256, 512, 3)).clip(0, 255).astype(np.uint8)
hc_real[256:, :] = np.random.normal(60, 22, (256, 512, 3)).clip(0, 255).astype(np.uint8)
test("Real photo - high contrast landscape", hc_real, "real")

# 4. Low-light dark photo with grain
lowlight = np.random.normal(40, 25, (512, 512, 3)).clip(0, 255).astype(np.uint8)
test("Real photo - low light with grain", lowlight, "real")

# 5. Bright overexposed photo
overexp = np.random.normal(220, 10, (512, 512, 3)).clip(0, 255).astype(np.uint8)
test("Real photo - overexposed bright", overexp, "real")

# 6. Photo with texture variety (grass/sky mix)
texture_real = np.zeros((512, 512, 3), np.uint8)
for y in range(512):
    for x in range(512):
        base = int(np.sin(y * 0.1) * 30 + np.cos(x * 0.07) * 20 + 128)
        texture_real[y, x] = [base, base + 10, base - 10]
noise6 = np.random.normal(0, 15, texture_real.shape).astype(np.int16)
texture_real = np.clip(texture_real.astype(np.int16) + noise6, 0, 255).astype(np.uint8)
test("Real photo - textured scene with noise", texture_real, "real")

print("=" * 60)
print("--- AI-GENERATED SIMULATIONS (expect AI or Likely AI) ---")
print()

# --- AI IMAGE SIMULATIONS (expect 'AI') ---

# 7. Perfectly flat synthetic image (no noise at all)
ai_flat = np.full((512, 512, 3), 128, dtype=np.uint8)
cv2.rectangle(ai_flat, (100, 100), (400, 400), (200, 100, 50), -1)
test("AI sim - flat synthetic blocks (no noise)", ai_flat, "ai")

# 8. Perfect linear gradient (AI upsampling artifact)
ai_grad = np.zeros((512, 512, 3), np.uint8)
for i in range(512):
    ai_grad[:, i] = int(i * 255 / 512)
test("AI sim - perfect smooth gradient", ai_grad, "ai")

# 9. Synthetic face-like shape with no noise, perfect geometry
ai_face = np.full((512, 512, 3), 180, dtype=np.uint8)
cv2.ellipse(ai_face, (256, 230), (100, 130), 0, 0, 360, (230, 200, 190), -1)
cv2.circle(ai_face, (220, 200), 15, (60, 40, 30), -1)
cv2.circle(ai_face, (290, 200), 15, (60, 40, 30), -1)
test("AI sim - synthetic face no noise", ai_face, "ai")

print("=" * 60)
print(f"RESULTS: {PASS} PASS / {FAIL} FAIL out of {PASS+FAIL} tests")
if FAIL == 0:
    print("All tests passed!")
else:
    print(f"WARNING: {FAIL} test(s) failed — may need threshold tuning.")
    raise SystemExit(1)
