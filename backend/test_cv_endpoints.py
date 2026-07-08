"""
Comprehensive Test Suite for TruthLens Computer Vision Processing Engine & Endpoints
"""

import sys
from pathlib import Path
import os
import json

fastapi_dir = Path(__file__).resolve().parent / "fake_python"
sys.path.insert(0, str(fastapi_dir))

import cv2
import numpy as np
import cv_processor as cvp
import api

def test_cv_engine_filters():
    print("Testing CV spatial filters, transforms, and edge operators...")
    # Synthetic test image with sharp transitions, circles, and gradients
    img = np.zeros((200, 300, 3), dtype=np.uint8)
    img[:, :] = [180, 150, 120]
    cv2.circle(img, (100, 100), 45, (0, 0, 255), -1)
    cv2.rectangle(img, (180, 40), (270, 160), (0, 255, 0), -1)
    cv2.putText(img, "TEST OCR", (30, 175), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)

    tested_filters = [
        "grayscale", "gaussian_blur", "median_blur", "bilateral", "box_blur",
        "sharpen", "clahe", "hist_equalize", "emboss", "canny", "sobel",
        "laplacian", "morph_gradient", "otsu", "adaptive_gaussian",
        "adaptive_mean", "binary_threshold", "invert", "ela", "fft_spectrum",
        "noise_residual", "heatmap_jet", "channel_red", "channel_green",
        "channel_blue", "channel_saturation", "preset_ocr", "preset_forensic",
        "preset_clarity"
    ]

    for f_name in tested_filters:
        out_img, metrics, desc = cvp.process_image(img, f_name)
        assert out_img is not None, f"Filter {f_name} returned None"
        assert out_img.shape[:2] == (200, 300), f"Shape mismatch for {f_name}: {out_img.shape}"
        assert metrics["sharpness_score"] >= 0, f"Invalid sharpness for {f_name}"
        b64 = cvp.encode_image_to_base64(out_img)
        assert b64.startswith("data:image/"), f"Invalid base64 encoding for {f_name}"

    print(f"✓ All {len(tested_filters)} Computer Vision filters processed and encoded successfully.")

def test_forensic_suite():
    print("Testing full forensic suite generation...")
    img = np.zeros((150, 200, 3), dtype=np.uint8)
    cv2.circle(img, (75, 75), 30, (255, 200, 0), -1)
    suite = cvp.run_full_forensic_suite(img)
    
    assert "metrics" in suite
    assert "findings" in suite
    assert "artifacts" in suite
    for key in ["ela", "fft_spectrum", "noise_residual", "canny_edges", "luminance_heatmap"]:
        assert key in suite["artifacts"]
        assert suite["artifacts"][key].startswith("data:image/")

    print(f"✓ Full forensic suite generated {len(suite['artifacts'])} visual artifacts and {len(suite['findings'])} findings.")

def test_api_filters_list():
    res = api.get_filters_list()
    assert res["total"] >= 25
    assert len(res["categories"]) >= 5
    print(f"✓ API get_filters_list verified ({res['total']} filters across {len(res['categories'])} categories).")

if __name__ == "__main__":
    print("\n=======================================================")
    print(" TruthLens Computer Vision Verification Test Suite")
    print("=======================================================\n")
    test_cv_engine_filters()
    test_forensic_suite()
    test_api_filters_list()
    print("\n=======================================================")
    print(" All Computer Vision Tests Passed Successfully! (100%)")
    print("=======================================================\n")
