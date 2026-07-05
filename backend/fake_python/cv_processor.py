"""
TruthLens Computer Vision Processing Engine
Provides digital image processing, spatial filters, edge detection,
adaptive binarization, frequency domain analysis (FFT), error level analysis (ELA),
and quantitative forensic metrics using OpenCV and NumPy.
"""

import cv2
import numpy as np
import base64
from typing import Dict, Any, Tuple, Optional, Union
import math


def decode_image_bytes(image_bytes: bytes) -> np.ndarray:
    """Decode raw image bytes into a BGR OpenCV NumPy array."""
    np_arr = np.frombuffer(image_bytes, np.uint8)
    img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Failed to decode image. Unsupported or corrupted format.")
    return img


def encode_image_to_base64(img: np.ndarray, format_ext: str = ".jpg", quality: int = 95) -> str:
    """Encode an OpenCV image array to base64 data URI."""
    ext = format_ext.lower()
    if ext not in [".jpg", ".jpeg", ".png", ".webp"]:
        ext = ".jpg"

    if ext in [".jpg", ".jpeg"]:
        params = [int(cv2.IMWRITE_JPEG_QUALITY), quality]
    elif ext == ".png":
        params = [int(cv2.IMWRITE_PNG_COMPRESSION), 4]
    elif ext == ".webp":
        params = [int(cv2.IMWRITE_WEBP_QUALITY), quality]
    else:
        params = []

    success, buffer = cv2.imencode(ext, img, params)
    if not success:
        raise ValueError("Failed to encode processed image.")
    b64_str = base64.b64encode(buffer).decode("utf-8")
    mime = "image/png" if ext == ".png" else "image/webp" if ext == ".webp" else "image/jpeg"
    return f"data:{mime};base64,{b64_str}"


def compute_image_metrics(img_bgr: np.ndarray) -> Dict[str, Any]:
    """
    Compute quantitative computer vision & forensic metrics from an image.
    - Dimensions, Megapixels, Aspect Ratio
    - Laplacian Sharpness Variance (blur / synthetic edge indicator)
    - Contrast (intensity standard deviation)
    - Mean Luminance / Brightness
    - Shannon Entropy (information density / texture complexity)
    - High-Frequency Noise Residual (sensor PRNU estimate)
    - ELA Discrepancy Score (compression uniformity)
    """
    h, w = img_bgr.shape[:2]
    total_pixels = h * w
    megapixels = round(total_pixels / 1_000_000, 2)
    aspect_ratio = round(w / h, 2) if h > 0 else 1.0

    # Grayscale conversion
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)

    # 1. Sharpness via Laplacian variance
    laplacian = cv2.Laplacian(gray, cv2.CV_64F)
    sharpness = float(laplacian.var())

    # 2. Contrast (standard deviation of gray values)
    contrast = float(np.std(gray))

    # 3. Mean brightness
    brightness = float(np.mean(gray))

    # 4. Shannon Entropy
    hist = cv2.calcHist([gray], [0], None, [256], [0, 256])
    hist_norm = hist.ravel() / (hist.sum() + 1e-7)
    non_zero = hist_norm[hist_norm > 0]
    entropy = float(-np.sum(non_zero * np.log2(non_zero)))

    # 5. High-frequency noise residual (subtract 3x3 median blur)
    denoised = cv2.medianBlur(gray, 3)
    noise_residual = cv2.absdiff(gray, denoised)
    noise_score = float(np.std(noise_residual))

    # 6. Error Level Analysis (ELA) error metric
    encode_param = [int(cv2.IMWRITE_JPEG_QUALITY), 90]
    _, enc = cv2.imencode(".jpg", img_bgr, encode_param)
    recompressed = cv2.imdecode(enc, cv2.IMREAD_COLOR)
    ela_diff = cv2.absdiff(img_bgr, recompressed)
    ela_mean = float(np.mean(ela_diff))
    ela_max = float(np.max(ela_diff))

    # 7. Color channel variance
    b_mean, g_mean, r_mean = [float(x) for x in cv2.mean(img_bgr)[:3]]

    # Heuristic ratings
    sharpness_label = "Very Sharp" if sharpness > 500 else "Moderate" if sharpness > 100 else "Soft / Blurry"
    noise_label = "Clean / Low Noise" if noise_score < 4.0 else "Normal Sensor Grain" if noise_score < 10.0 else "High Noise / Grain"

    return {
        "dimensions": f"{w}x{h}",
        "width": w,
        "height": h,
        "megapixels": megapixels,
        "aspect_ratio": aspect_ratio,
        "sharpness_score": round(sharpness, 2),
        "sharpness_rating": sharpness_label,
        "contrast_score": round(contrast, 2),
        "brightness_mean": round(brightness, 1),
        "entropy": round(entropy, 2),
        "noise_estimate": round(noise_score, 2),
        "noise_rating": noise_label,
        "ela_mean_diff": round(ela_mean, 2),
        "ela_max_diff": round(ela_max, 2),
        "channel_means": {
            "red": round(r_mean, 1),
            "green": round(g_mean, 1),
            "blue": round(b_mean, 1)
        }
    }


# ─── INDIVIDUAL COMPUTER VISION FILTERS ────────────────────────────────────────

def apply_grayscale(img: np.ndarray) -> np.ndarray:
    """Standard luminance weighting conversion (0.299R + 0.587G + 0.114B)."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    return cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)


def apply_gaussian_blur(img: np.ndarray, kernel_size: int = 5, sigma: float = 1.5) -> np.ndarray:
    """Gaussian smoothing kernel for Gaussian noise suppression."""
    k = max(3, kernel_size if kernel_size % 2 == 1 else kernel_size + 1)
    return cv2.GaussianBlur(img, (k, k), sigma)


def apply_median_blur(img: np.ndarray, kernel_size: int = 5) -> np.ndarray:
    """Non-linear median filter for salt-and-pepper / impulse noise removal."""
    k = max(3, kernel_size if kernel_size % 2 == 1 else kernel_size + 1)
    return cv2.medianBlur(img, k)


def apply_bilateral_filter(img: np.ndarray, d: int = 9, sigma_color: float = 75, sigma_space: float = 75) -> np.ndarray:
    """Edge-preserving bilateral filter that smooths textures while preserving sharp boundaries."""
    return cv2.bilateralFilter(img, d, sigma_color, sigma_space)


def apply_box_blur(img: np.ndarray, kernel_size: int = 5) -> np.ndarray:
    """Normalized box blur."""
    k = max(1, kernel_size)
    return cv2.blur(img, (k, k))


def apply_sharpen(img: np.ndarray, strength: float = 1.0) -> np.ndarray:
    """Unsharp masking sharpening filter amplifying fine high-frequency details."""
    gaussian = cv2.GaussianBlur(img, (0, 0), 2.0)
    # unsharp mask = original + strength * (original - blurred)
    sharpened = cv2.addWeighted(img, 1.0 + strength, gaussian, -strength, 0)
    return np.clip(sharpened, 0, 255).astype(np.uint8)


def apply_clahe(img: np.ndarray, clip_limit: float = 2.5, tile_size: int = 8) -> np.ndarray:
    """
    Contrast Limited Adaptive Histogram Equalization.
    Operates on LAB color space luminance channel to boost local contrast without color distortion.
    """
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    t = max(2, tile_size)
    clahe = cv2.createCLAHE(clipLimit=float(clip_limit), tileGridSize=(t, t))
    cl = clahe.apply(l)
    merged = cv2.merge((cl, a, b))
    return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)


def apply_hist_equalize(img: np.ndarray) -> np.ndarray:
    """Global histogram equalization across Y channel of YCrCb color space."""
    ycrcb = cv2.cvtColor(img, cv2.COLOR_BGR2YCrCb)
    y, cr, cb = cv2.split(ycrcb)
    eq_y = cv2.equalizeHist(y)
    merged = cv2.merge((eq_y, cr, cb))
    return cv2.cvtColor(merged, cv2.COLOR_YCrCb2BGR)


def apply_emboss(img: np.ndarray) -> np.ndarray:
    """Directional 3D relief convolution kernel highlighting surface depth."""
    kernel = np.array([
        [-2, -1, 0],
        [-1,  1, 1],
        [ 0,  1, 2]
    ], dtype=np.float32)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    embossed = cv2.filter2D(gray, -1, kernel) + 128
    embossed = np.clip(embossed, 0, 255).astype(np.uint8)
    return cv2.cvtColor(embossed, cv2.COLOR_GRAY2BGR)


def apply_canny(img: np.ndarray, threshold1: int = 50, threshold2: int = 150) -> np.ndarray:
    """
    Canny Edge Detection: multi-stage edge detection with Gaussian blur,
    Sobel gradient magnitude/angle, non-maximum suppression, and hysteresis thresholding.
    """
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (3, 3), 1.0)
    edges = cv2.Canny(blurred, int(threshold1), int(threshold2))
    return cv2.cvtColor(edges, cv2.COLOR_GRAY2BGR)


def apply_sobel(img: np.ndarray, direction: str = "combined") -> np.ndarray:
    """
    First-order spatial derivative Sobel operator.
    direction: 'x', 'y', or 'combined'
    """
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    sobel_x = cv2.Sobel(blurred, cv2.CV_64F, 1, 0, ksize=3)
    sobel_y = cv2.Sobel(blurred, cv2.CV_64F, 0, 1, ksize=3)

    if direction == "x":
        grad = np.absolute(sobel_x)
    elif direction == "y":
        grad = np.absolute(sobel_y)
    else:
        grad = np.sqrt(sobel_x**2 + sobel_y**2)

    grad = np.clip(grad / (grad.max() + 1e-7) * 255, 0, 255).astype(np.uint8)
    return cv2.cvtColor(grad, cv2.COLOR_GRAY2BGR)


def apply_laplacian(img: np.ndarray) -> np.ndarray:
    """Second-order derivative Laplacian filter highlighting rapid intensity transitions."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    lap = cv2.Laplacian(gray, cv2.CV_64F)
    lap_abs = np.clip(np.absolute(lap), 0, 255).astype(np.uint8)
    return cv2.cvtColor(lap_abs, cv2.COLOR_GRAY2BGR)


def apply_morphological_gradient(img: np.ndarray, kernel_size: int = 3) -> np.ndarray:
    """Morphological gradient (Dilation minus Erosion) outlining structural boundaries."""
    k = max(3, kernel_size if kernel_size % 2 == 1 else kernel_size + 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (k, k))
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    gradient = cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, kernel)
    return cv2.cvtColor(gradient, cv2.COLOR_GRAY2BGR)


def apply_otsu_threshold(img: np.ndarray) -> np.ndarray:
    """Otsu's global binarization: calculates optimal intra-class variance cutoff."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    _, thresh = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return cv2.cvtColor(thresh, cv2.COLOR_GRAY2BGR)


def apply_adaptive_gaussian_threshold(img: np.ndarray, block_size: int = 15, c_val: int = 4) -> np.ndarray:
    """Adaptive Gaussian thresholding: computes local threshold using Gaussian-weighted window."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    bs = max(3, block_size if block_size % 2 == 1 else block_size + 1)
    thresh = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, bs, int(c_val))
    return cv2.cvtColor(thresh, cv2.COLOR_GRAY2BGR)


def apply_adaptive_mean_threshold(img: np.ndarray, block_size: int = 15, c_val: int = 4) -> np.ndarray:
    """Adaptive Mean thresholding: computes local threshold from neighborhood mean."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    bs = max(3, block_size if block_size % 2 == 1 else block_size + 1)
    thresh = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY, bs, int(c_val))
    return cv2.cvtColor(thresh, cv2.COLOR_GRAY2BGR)


def apply_binary_threshold(img: np.ndarray, threshold_val: int = 128) -> np.ndarray:
    """Standard global binary threshold with fixed cutoff value."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    _, thresh = cv2.threshold(gray, int(threshold_val), 255, cv2.THRESH_BINARY)
    return cv2.cvtColor(thresh, cv2.COLOR_GRAY2BGR)


def apply_invert(img: np.ndarray) -> np.ndarray:
    """Negative image (bitwise NOT inversion)."""
    return cv2.bitwise_not(img)


# ─── DIGITAL FORENSIC TECHNIQUES ──────────────────────────────────────────────

def apply_ela(img: np.ndarray, quality: int = 90, scale: int = 15, colormap: bool = True) -> np.ndarray:
    """
    Error Level Analysis (ELA).
    Identifies areas of differing compression levels across an image.
    Inauthentic or digitally altered / spliced elements will compress differently from the background.
    """
    q = max(50, min(100, int(quality)))
    s = max(5, min(50, int(scale)))

    encode_param = [int(cv2.IMWRITE_JPEG_QUALITY), q]
    _, enc = cv2.imencode(".jpg", img, encode_param)
    recompressed = cv2.imdecode(enc, cv2.IMREAD_COLOR)

    # Compute absolute difference
    diff = cv2.absdiff(img, recompressed)

    # Scale the difference
    scaled_diff = cv2.convertScaleAbs(diff, alpha=float(s))

    if colormap:
        # Convert to grayscale first then apply JET heat map for vivid visualization
        gray_diff = cv2.cvtColor(scaled_diff, cv2.COLOR_BGR2GRAY)
        heat = cv2.applyColorMap(gray_diff, cv2.COLORMAP_JET)
        return heat

    return scaled_diff


def apply_fft_spectrum(img: np.ndarray, colormap: bool = True) -> np.ndarray:
    """
    2D Fast Fourier Transform (FFT) Magnitude Spectrum.
    Exposes high-frequency spatial periodicity, checkerboard GAN artifacts,
    and synthetic generator spectral fingerprints.
    """
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    # Compute 2D FFT
    f = np.fft.fft2(gray)
    fshift = np.fft.fftshift(f)

    # Log-scaled magnitude spectrum
    magnitude = 20 * np.log(np.abs(fshift) + 1.0)
    mag_norm = cv2.normalize(magnitude, None, 0, 255, cv2.NORM_MINMAX, dtype=cv2.CV_8U)

    if colormap:
        return cv2.applyColorMap(mag_norm, cv2.COLORMAP_INFERNO)
    return cv2.cvtColor(mag_norm, cv2.COLOR_GRAY2BGR)


def apply_noise_residual(img: np.ndarray, scale: int = 8) -> np.ndarray:
    """
    High-Pass Sensor Noise Residual Analysis (PRNU pattern).
    Extracts high-frequency noise by subtracting a smoothed version.
    Real cameras exhibit natural sensor noise, whereas AI generators show synthetic smoothness.
    """
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    denoised = cv2.bilateralFilter(gray, 7, 50, 50)
    residual = cv2.absdiff(gray, denoised)
    scaled_res = cv2.convertScaleAbs(residual, alpha=float(scale))
    return cv2.applyColorMap(scaled_res, cv2.COLORMAP_VIRIDIS)


def apply_heatmap_jet(img: np.ndarray) -> np.ndarray:
    """Pseudo-color JET intensity heatmap for luminance & shadow analysis."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    return cv2.applyColorMap(gray, cv2.COLORMAP_JET)


def apply_color_channel(img: np.ndarray, channel: str = "red") -> np.ndarray:
    """Decompose image into isolated RGB or HSV color channels."""
    ch = channel.lower()
    b, g, r = cv2.split(img)
    zeros = np.zeros_like(b)

    if ch == "red":
        return cv2.merge((zeros, zeros, r))
    elif ch == "green":
        return cv2.merge((zeros, g, zeros))
    elif ch == "blue":
        return cv2.merge((b, zeros, zeros))
    elif ch == "saturation":
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        _, s, _ = cv2.split(hsv)
        return cv2.applyColorMap(s, cv2.COLORMAP_MAGMA)
    elif ch == "hue":
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        h, _, _ = cv2.split(hsv)
        return cv2.applyColorMap(h, cv2.COLORMAP_HSV)
    return img


# ─── COMPOSITE PRESETS ────────────────────────────────────────────────────────

def apply_preset_ocr(img: np.ndarray) -> np.ndarray:
    """
    Optimal OCR Preprocessing Pipeline:
    Grayscale -> Bilateral Filter (noise reduction without blurring edges) ->
    CLAHE (adaptive contrast enhancement) -> Adaptive Gaussian Binarization.
    """
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    denoised = cv2.bilateralFilter(gray, 7, 50, 50)
    clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(denoised)
    binary = cv2.adaptiveThreshold(enhanced, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 15, 4)
    return cv2.cvtColor(binary, cv2.COLOR_GRAY2BGR)


def apply_preset_forensic(img: np.ndarray) -> np.ndarray:
    """Composite forensic inspection: high-contrast ELA overlaid on edge boundary map."""
    ela = apply_ela(img, quality=90, scale=18, colormap=True)
    edges = apply_canny(img, threshold1=60, threshold2=160)
    # Blend ELA heatmap with subtle edge lines
    blended = cv2.addWeighted(ela, 0.85, edges, 0.35, 0)
    return blended


def apply_preset_clarity(img: np.ndarray) -> np.ndarray:
    """Clarity & Detail Booster: Bilateral Filter + CLAHE + Unsharp Mask."""
    smoothed = cv2.bilateralFilter(img, 7, 40, 40)
    contrast = apply_clahe(smoothed, clip_limit=2.0, tile_size=8)
    sharpened = apply_sharpen(contrast, strength=0.8)
    return sharpened


# ─── MASTER DISPATCHER ────────────────────────────────────────────────────────

FILTER_REGISTRY = {
    "grayscale": {"func": apply_grayscale, "category": "enhancement", "name": "Grayscale", "desc": "Standard luminance weighting (0.299R + 0.587G + 0.114B)."},
    "gaussian_blur": {"func": apply_gaussian_blur, "category": "blur", "name": "Gaussian Blur", "desc": "Gaussian kernel smoothing for noise reduction."},
    "median_blur": {"func": apply_median_blur, "category": "blur", "name": "Median Filter", "desc": "Non-linear filter ideal for impulse / salt-and-pepper noise removal."},
    "bilateral": {"func": apply_bilateral_filter, "category": "blur", "name": "Bilateral Filter", "desc": "Edge-preserving smoothing that keeps sharp boundaries crisp."},
    "box_blur": {"func": apply_box_blur, "category": "blur", "name": "Box Blur", "desc": "Normalized box blur filtering."},
    "sharpen": {"func": apply_sharpen, "category": "enhancement", "name": "Sharpen (Unsharp Mask)", "desc": "High-boost filtering amplifying high-frequency edge details."},
    "clahe": {"func": apply_clahe, "category": "enhancement", "name": "CLAHE Contrast", "desc": "Contrast Limited Adaptive Histogram Equalization for balanced local contrast."},
    "hist_equalize": {"func": apply_hist_equalize, "category": "enhancement", "name": "Histogram Equalization", "desc": "Global contrast stretching across luminance channel."},
    "emboss": {"func": apply_emboss, "category": "enhancement", "name": "Emboss (3D Relief)", "desc": "Directional convolution kernel highlighting 3D surface relief."},
    "canny": {"func": apply_canny, "category": "edges", "name": "Canny Edge Detection", "desc": "Multi-stage optimal edge detector with hysteresis thresholding."},
    "sobel": {"func": apply_sobel, "category": "edges", "name": "Sobel Gradient", "desc": "First-order spatial derivative calculating directional edge intensity."},
    "laplacian": {"func": apply_laplacian, "category": "edges", "name": "Laplacian Operator", "desc": "Second-order derivative highlighting rapid intensity transitions."},
    "morph_gradient": {"func": apply_morphological_gradient, "category": "edges", "name": "Morphological Gradient", "desc": "Dilation minus Erosion highlighting outer object boundaries."},
    "otsu": {"func": apply_otsu_threshold, "category": "threshold", "name": "Otsu Binarization", "desc": "Automatic global thresholding into pure black and white."},
    "adaptive_gaussian": {"func": apply_adaptive_gaussian_threshold, "category": "threshold", "name": "Adaptive Gaussian", "desc": "Local window thresholding overcoming shadows & uneven lighting."},
    "adaptive_mean": {"func": apply_adaptive_mean_threshold, "category": "threshold", "name": "Adaptive Mean", "desc": "Neighborhood mean thresholding for document binarization."},
    "binary_threshold": {"func": apply_binary_threshold, "category": "threshold", "name": "Binary Threshold", "desc": "Global cutoff threshold separating light and dark pixels."},
    "invert": {"func": apply_invert, "category": "enhancement", "name": "Invert (Negative)", "desc": "Bitwise inversion of color intensities."},
    "ela": {"func": apply_ela, "category": "forensics", "name": "Error Level Analysis (ELA)", "desc": "Detects compression inconsistencies and digital tampering."},
    "fft_spectrum": {"func": apply_fft_spectrum, "category": "forensics", "name": "2D Fourier Spectrum (FFT)", "desc": "Frequency domain visualization exposing periodic GAN & diffusion artifacts."},
    "noise_residual": {"func": apply_noise_residual, "category": "forensics", "name": "Noise Residual (PRNU)", "desc": "High-pass sensor noise pattern analysis revealing synthetic smoothing."},
    "heatmap_jet": {"func": apply_heatmap_jet, "category": "forensics", "name": "Luminance Heatmap (JET)", "desc": "Pseudo-color intensity mapping for lighting & shadow consistency."},
    "channel_red": {"func": lambda img, **kw: apply_color_channel(img, "red"), "category": "channels", "name": "Red Channel", "desc": "Isolates the red spectrum channel."},
    "channel_green": {"func": lambda img, **kw: apply_color_channel(img, "green"), "category": "channels", "name": "Green Channel", "desc": "Isolates the green spectrum channel."},
    "channel_blue": {"func": lambda img, **kw: apply_color_channel(img, "blue"), "category": "channels", "name": "Blue Channel", "desc": "Isolates the blue spectrum channel."},
    "channel_saturation": {"func": lambda img, **kw: apply_color_channel(img, "saturation"), "category": "channels", "name": "HSV Saturation", "desc": "Color saturation intensity heatmap."},
    "preset_ocr": {"func": lambda img, **kw: apply_preset_ocr(img), "category": "presets", "name": "Preset: OCR Optimal", "desc": "Full OCR preparation pipeline: Bilateral Denoise -> CLAHE -> Adaptive Binarization."},
    "preset_forensic": {"func": lambda img, **kw: apply_preset_forensic(img), "category": "presets", "name": "Preset: Forensic Suite", "desc": "Error Level Analysis blended with Canny edge anomalies."},
    "preset_clarity": {"func": lambda img, **kw: apply_preset_clarity(img), "category": "presets", "name": "Preset: Clarity & Detail", "desc": "Denoise + CLAHE + Unsharp Mask for optimal visual clarity."}
}


def process_image(img_bgr: np.ndarray, filter_type: str, params: Optional[Dict[str, Any]] = None) -> Tuple[np.ndarray, Dict[str, Any], str]:
    """
    Execute a requested CV filter with custom parameters.
    Returns: (processed_bgr_image, metrics_dict, description_str)
    """
    params = params or {}
    f_key = filter_type.lower().strip()
    if f_key not in FILTER_REGISTRY:
        raise ValueError(f"Unknown filter type '{filter_type}'. Available: {list(FILTER_REGISTRY.keys())}")

    entry = FILTER_REGISTRY[f_key]
    func = entry["func"]
    desc = entry["desc"]

    # Parameter dispatching
    try:
        if f_key == "gaussian_blur":
            k = int(params.get("kernel_size", 5))
            s = float(params.get("sigma", 1.5))
            res = func(img_bgr, kernel_size=k, sigma=s)
        elif f_key == "median_blur":
            k = int(params.get("kernel_size", 5))
            res = func(img_bgr, kernel_size=k)
        elif f_key == "bilateral":
            d = int(params.get("d", 9))
            sc = float(params.get("sigma_color", 75))
            ss = float(params.get("sigma_space", 75))
            res = func(img_bgr, d=d, sigma_color=sc, sigma_space=ss)
        elif f_key == "box_blur":
            k = int(params.get("kernel_size", 5))
            res = func(img_bgr, kernel_size=k)
        elif f_key == "sharpen":
            st = float(params.get("strength", 1.0))
            res = func(img_bgr, strength=st)
        elif f_key == "clahe":
            cl = float(params.get("clip_limit", 2.5))
            ts = int(params.get("tile_size", 8))
            res = func(img_bgr, clip_limit=cl, tile_size=ts)
        elif f_key == "canny":
            t1 = int(params.get("threshold1", 50))
            t2 = int(params.get("threshold2", 150))
            res = func(img_bgr, threshold1=t1, threshold2=t2)
        elif f_key == "sobel":
            d = str(params.get("direction", "combined"))
            res = func(img_bgr, direction=d)
        elif f_key == "morph_gradient":
            k = int(params.get("kernel_size", 3))
            res = func(img_bgr, kernel_size=k)
        elif f_key in ["adaptive_gaussian", "adaptive_mean"]:
            bs = int(params.get("block_size", 15))
            c = int(params.get("c_val", 4))
            res = func(img_bgr, block_size=bs, c_val=c)
        elif f_key == "binary_threshold":
            tv = int(params.get("threshold_val", 128))
            res = func(img_bgr, threshold_val=tv)
        elif f_key == "ela":
            q = int(params.get("quality", 90))
            sc = int(params.get("scale", 15))
            cm = bool(params.get("colormap", True))
            res = func(img_bgr, quality=q, scale=sc, colormap=cm)
        elif f_key == "fft_spectrum":
            cm = bool(params.get("colormap", True))
            res = func(img_bgr, colormap=cm)
        elif f_key == "noise_residual":
            sc = int(params.get("scale", 8))
            res = func(img_bgr, scale=sc)
        else:
            res = func(img_bgr)
    except Exception as e:
        raise RuntimeError(f"Error executing filter '{filter_type}': {str(e)}")

    metrics = compute_image_metrics(res)
    return res, metrics, desc


def run_full_forensic_suite(img_bgr: np.ndarray) -> Dict[str, Any]:
    """
    Run the complete computer vision forensic suite across an image.
    Generates ELA, FFT spectrum, Canny edge map, Noise residual, and Luminance heatmap,
    along with calculated metrics and automated forensic findings.
    """
    orig_metrics = compute_image_metrics(img_bgr)

    # 1. Error Level Analysis
    ela_img = apply_ela(img_bgr, quality=90, scale=16, colormap=True)
    ela_b64 = encode_image_to_base64(ela_img, ".jpg", 90)

    # 2. 2D FFT Magnitude Spectrum
    fft_img = apply_fft_spectrum(img_bgr, colormap=True)
    fft_b64 = encode_image_to_base64(fft_img, ".jpg", 90)

    # 3. High-Pass Noise Residual
    noise_img = apply_noise_residual(img_bgr, scale=8)
    noise_b64 = encode_image_to_base64(noise_img, ".jpg", 90)

    # 4. Canny Edge Map
    canny_img = apply_canny(img_bgr, threshold1=60, threshold2=160)
    canny_b64 = encode_image_to_base64(canny_img, ".png")

    # 5. Pseudo-color JET Heatmap
    heat_img = apply_heatmap_jet(img_bgr)
    heat_b64 = encode_image_to_base64(heat_img, ".jpg", 90)

    # Forensic analysis rules & observations
    findings = []
    if orig_metrics["ela_max_diff"] > 80:
        findings.append(f"Significant compression anomaly detected (Peak ELA diff: {orig_metrics['ela_max_diff']}). Possible localized digital edit or splice.")
    else:
        findings.append("Compression error levels appear relatively uniform across the frame.")

    if orig_metrics["sharpness_score"] < 60:
        findings.append("Low Laplacian variance indicates overall soft focus or synthetic diffusion smoothing.")
    elif orig_metrics["sharpness_score"] > 600:
        findings.append("High Laplacian sharpness variance confirms rich micro-textures and sharp edge transitions.")

    if orig_metrics["noise_estimate"] < 3.0:
        findings.append("Unusually low noise residual. Camera sensor PRNU pattern is missing or suppressed, common in AI generation.")
    elif orig_metrics["noise_estimate"] > 12.0:
        findings.append("Pronounced sensor grain / shot noise detected, consistent with high-ISO optical photography.")

    return {
        "metrics": orig_metrics,
        "findings": findings,
        "artifacts": {
            "ela": ela_b64,
            "fft_spectrum": fft_b64,
            "noise_residual": noise_b64,
            "canny_edges": canny_b64,
            "luminance_heatmap": heat_b64
        }
    }


def _compute_local_variance_map(gray: np.ndarray, block_size: int = 16) -> Dict[str, float]:
    """
    Compute local variance across non-overlapping blocks.
    Real photos have HIGH variance of local variances (some regions sharp, some blurry).
    AI images tend to have UNIFORM local variances (globally consistent detail level).
    """
    h, w = gray.shape
    variances = []
    for y in range(0, h - block_size, block_size):
        for x in range(0, w - block_size, block_size):
            block = gray[y:y+block_size, x:x+block_size].astype(np.float32)
            variances.append(float(np.var(block)))
    if not variances:
        return {"mean": 0.0, "std": 0.0, "cv": 0.0}
    mean_v = float(np.mean(variances))
    std_v = float(np.std(variances))
    # Coefficient of Variation: high = natural, low = synthetic uniform
    cv = std_v / (mean_v + 1e-7)
    return {"mean": round(mean_v, 2), "std": round(std_v, 2), "cv": round(cv, 4)}


def _compute_dct_coefficient_stats(gray: np.ndarray) -> Dict[str, float]:
    """
    Analyze 8x8 DCT block coefficient distributions.
    Real JPEG images have specific quantization rounding patterns.
    AI-generated images often show unnaturally smooth DCT distributions.
    """
    h, w = gray.shape
    img_f = gray.astype(np.float32) - 128.0
    ac_energies = []
    zero_ratio_list = []

    for y in range(0, h - 8, 8):
        for x in range(0, w - 8, 8):
            block = img_f[y:y+8, x:x+8]
            dct_block = cv2.dct(block)
            # AC components (all except DC at [0,0])
            ac = dct_block.flatten()[1:]
            energy = float(np.sum(ac ** 2))
            ac_energies.append(energy)
            zero_count = int(np.sum(np.abs(ac) < 2.0))
            zero_ratio_list.append(zero_count / len(ac))

    if not ac_energies:
        return {"mean_ac_energy": 0.0, "std_ac_energy": 0.0, "mean_zero_ratio": 0.5}

    return {
        "mean_ac_energy": round(float(np.mean(ac_energies)), 2),
        "std_ac_energy": round(float(np.std(ac_energies)), 2),
        "mean_zero_ratio": round(float(np.mean(zero_ratio_list)), 4),
    }


def _compute_color_channel_correlation(img_bgr: np.ndarray) -> Dict[str, float]:
    """
    Real photos have natural inter-channel correlation due to Bayer filter demosaicking.
    AI images often have unusual or overly perfect channel correlations.
    """
    b = img_bgr[:, :, 0].astype(np.float32).flatten()
    g = img_bgr[:, :, 1].astype(np.float32).flatten()
    r = img_bgr[:, :, 2].astype(np.float32).flatten()

    def pearson(a, b):
        a_m = a - np.mean(a)
        b_m = b - np.mean(b)
        denom = (np.std(a) * np.std(b) + 1e-7)
        return float(np.mean(a_m * b_m) / denom)

    rg = pearson(r, g)
    rb = pearson(r, b)
    gb = pearson(g, b)
    return {"r_g": round(rg, 4), "r_b": round(rb, 4), "g_b": round(gb, 4)}


def _compute_texture_homogeneity(gray: np.ndarray) -> float:
    """
    Compute GLCM-inspired local homogeneity using LBP-like micro-texture variance.
    Real photos have irregular texture diversity.
    AI images are often overly homogeneous in flat regions.
    """
    # Sobel gradient magnitude map
    sobel_x = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    sobel_y = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    grad_mag = np.sqrt(sobel_x**2 + sobel_y**2)
    # Normalize
    grad_mag = grad_mag / (grad_mag.max() + 1e-7)
    # Homogeneity = how many pixels are near-zero gradient (flat / plastic look)
    flat_ratio = float(np.mean(grad_mag < 0.05))
    return round(flat_ratio, 4)


def detect_ai_with_cv_filters(img_or_bytes) -> Dict[str, Any]:
    """
    Advanced Multi-Signal AI Image Detector v2.
    
    Uses 8 independent forensic signals with hard veto logic:
    - Any strong authenticity veto (real sensor PRNU + natural FFT + ELA in range)
      OVERRIDES AI suspicion to prevent false positives on real photos.
    - Requires 3+ INDEPENDENT hard anomalies to declare AI-Generated.
    - Ambiguous = "Real Photograph" by default (innocent until proven guilty).

    Signals:
      1. PRNU Sensor Noise Residual  
      2. 2D FFT Spectral Spike Analysis
      3. ELA Compression Profile
      4. Shannon Entropy
      5. Local Variance Coefficient of Variation (natural scenes = high variation)
      6. DCT Block AC Energy Distribution
      7. Color Channel Inter-Correlation
      8. Texture Gradient Homogeneity
    """
    if isinstance(img_or_bytes, bytes):
        img_bgr = decode_image_bytes(img_or_bytes)
    else:
        img_bgr = img_or_bytes

    suite = run_full_forensic_suite(img_bgr)
    metrics = suite["metrics"]
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)

    # ── Collect all forensic signals ──────────────────────────────────────────
    noise       = float(metrics["noise_estimate"])
    ela_mean    = float(metrics["ela_mean_diff"])
    ela_max     = float(metrics["ela_max_diff"])
    entropy     = float(metrics["entropy"])
    sharpness   = float(metrics["sharpness_score"])
    h, w        = gray.shape

    # Signal 5: Local variance map
    lv = _compute_local_variance_map(gray)
    local_var_cv = lv["cv"]  # natural photos: >0.8, AI: <0.4

    # Signal 6: DCT block stats
    dct_stats = _compute_dct_coefficient_stats(gray)
    dct_zero_ratio = dct_stats["mean_zero_ratio"]  # AI tends > 0.72 (over-smooth)

    # Signal 7: Color channel correlation
    ch_corr = _compute_color_channel_correlation(img_bgr)
    max_corr = max(abs(ch_corr["r_g"]), abs(ch_corr["r_b"]), abs(ch_corr["g_b"]))
    # Overly perfect correlation (>0.98) or near-zero (<0.3) = suspicious
    # Natural photos: 0.5–0.95 range

    # Signal 8: Texture homogeneity
    flat_ratio = _compute_texture_homogeneity(gray)
    # Real photos: 0.05–0.50; AI "painterly" smooth: >0.65

    # Signal 2: 2D FFT spike analysis
    f       = np.fft.fft2(gray)
    fshift  = np.fft.fftshift(f)
    mag     = np.log(np.abs(fshift) + 1.0)
    cy, cx  = h // 2, w // 2
    y_arr, x_arr = np.ogrid[:h, :w]
    dist    = np.sqrt((x_arr - cx)**2 + (y_arr - cy)**2)
    hf_mask = dist > (min(h, w) // 3)
    hf_mag  = mag[hf_mask]

    spike_density = 0.0
    if len(hf_mag) > 0:
        mean_hf = float(np.mean(hf_mag))
        std_hf  = float(np.std(hf_mag)) + 1e-7
        outliers = int(np.sum(hf_mag > (mean_hf + 3.5 * std_hf)))
        spike_density = float((outliers / len(hf_mag)) * 1000)

    # ── HARD VETO: If strong real-photo signals present, return Real immediately ──
    # A real photo will ALWAYS have at least some sensor noise.
    # Three-way veto: PRNU + natural FFT + ELA in range → definitely real
    strong_prnu      = noise >= 2.0          # real sensor grain
    natural_fft      = spike_density < 1.5   # no periodic lattice spikes
    natural_ela      = 1.5 <= ela_mean <= 30.0  # normal JPEG compression range
    high_local_var   = local_var_cv >= 0.6   # natural scene complexity
    natural_entropy  = entropy >= 6.2         # rich real-world information

    # Count authenticity evidence
    auth_evidence_count = sum([strong_prnu, natural_fft, natural_ela, high_local_var, natural_entropy])

    # HARD VETO: 4 or 5 of 5 real-photo signals → definitely Real Photograph
    if auth_evidence_count >= 4:
        confidence = min(97, 75 + auth_evidence_count * 4)
        evidence_list = []
        if strong_prnu:
            evidence_list.append(f"Camera sensor PRNU grain (σ={noise:.2f})")
        if natural_fft:
            evidence_list.append(f"Natural radial FFT falloff (spike index={spike_density:.2f})")
        if natural_ela:
            evidence_list.append(f"Authentic JPEG compression history (ELA mean={ela_mean:.1f})")
        if high_local_var:
            evidence_list.append(f"Natural scene complexity (local variance CV={local_var_cv:.2f})")
        if natural_entropy:
            evidence_list.append(f"Rich optical entropy ({entropy:.2f} bits)")
        return {
            "verdict": "Real Photograph",
            "confidence_percentage": confidence,
            "detailed_reasoning": (
                f"Multiple independent forensic signals confirm authentic photographic origin ({confidence}% confidence). "
                f"Evidence: {'; '.join(evidence_list)}."
            ),
            "visual_inconsistencies": [],
            "ai_generation_indicators": evidence_list,
            "spectral_spike_density": spike_density,
            "cv_forensics": suite,
            "detection_engine": "CV Forensic Classifier v2 (Multi-Signal Veto)"
        }

    # ── AI ANOMALY SCORING: Requires 3+ INDEPENDENT hard anomalies ───────────
    hard_anomalies   = []  # each is a confirmed AI artifact signal
    soft_anomalies   = []  # supporting evidence (not conclusive alone)
    real_indicators  = []  # partial real-photo evidence

    # --- Signal 1: PRNU Noise ---
    if noise < 0.8:
        hard_anomalies.append(f"Zero sensor noise residual (PRNU={noise:.2f}) — synthetic pixel smoothing")
    elif noise < 1.5:
        soft_anomalies.append(f"Very low sensor noise (PRNU={noise:.2f}); possible AI over-smoothing")
    elif noise >= 1.5:
        real_indicators.append(f"Sensor noise grain present (PRNU={noise:.2f})")

    # --- Signal 2: FFT spike density ---
    if spike_density > 5.0:
        hard_anomalies.append(f"Strong periodic FFT lattice spikes (density={spike_density:.2f}) — generative decoder artifact")
    elif spike_density > 2.5:
        soft_anomalies.append(f"Moderate spectral clustering (density={spike_density:.2f})")
    else:
        real_indicators.append(f"Natural Fourier spectrum (spike density={spike_density:.2f})")

    # --- Signal 3: ELA compression profile ---
    if ela_mean < 0.8 and noise < 1.2:
        hard_anomalies.append(f"No JPEG compression history (ELA mean={ela_mean:.2f}) — raw synthetic render")
    elif ela_max > 150.0 and ela_mean < 5.0:
        hard_anomalies.append(f"Extreme localized ELA peak ({ela_max:.0f}) with low mean ({ela_mean:.1f}) — inpainting/splicing")
    elif natural_ela:
        real_indicators.append(f"Normal JPEG compression history (ELA mean={ela_mean:.1f})")

    # --- Signal 4: Shannon entropy ---
    if entropy < 4.5:
        hard_anomalies.append(f"Severely constrained entropy ({entropy:.2f} bits) — unnatural pixel distribution")
    elif entropy < 5.5:
        soft_anomalies.append(f"Below-average entropy ({entropy:.2f} bits)")
    elif entropy >= 6.2:
        real_indicators.append(f"Rich scene entropy ({entropy:.2f} bits)")

    # --- Signal 5: Local variance coefficient of variation ---
    if local_var_cv < 0.25:
        hard_anomalies.append(f"Extreme local variance uniformity (CV={local_var_cv:.2f}) — AI uniform detail level")
    elif local_var_cv < 0.45:
        soft_anomalies.append(f"Low local complexity variation (CV={local_var_cv:.2f})")
    elif local_var_cv >= 0.6:
        real_indicators.append(f"Natural scene complexity variation (CV={local_var_cv:.2f})")

    # --- Signal 6: DCT zero ratio (over-smoothing in frequency domain) ---
    if dct_zero_ratio > 0.80:
        hard_anomalies.append(f"Over-smoothed DCT blocks ({dct_zero_ratio*100:.0f}% near-zero AC) — AI upsampling artifact")
    elif dct_zero_ratio > 0.70:
        soft_anomalies.append(f"High DCT smoothness ratio ({dct_zero_ratio*100:.0f}%)")

    # --- Signal 7: Color channel correlation ---
    if max_corr > 0.995:
        hard_anomalies.append(f"Near-perfect inter-channel correlation ({max_corr:.4f}) — synthetic color space")
    elif max_corr < 0.25:
        soft_anomalies.append(f"Unusually low channel correlation ({max_corr:.3f})")
    # Natural range (0.4–0.98) is not flagged

    # --- Signal 8: Texture flatness ---
    if flat_ratio > 0.70:
        hard_anomalies.append(f"Extreme texture flatness ({flat_ratio*100:.0f}% near-zero gradient) — AI painterly smoothing")
    elif flat_ratio > 0.55:
        soft_anomalies.append(f"High proportion of flat texture regions ({flat_ratio*100:.0f}%)")
    elif flat_ratio < 0.50:
        real_indicators.append(f"Natural gradient diversity ({flat_ratio*100:.0f}% flat regions)")

    # ── FINAL VERDICT ─────────────────────────────────────────────────────────
    n_hard   = len(hard_anomalies)
    n_soft   = len(soft_anomalies)
    n_real   = len(real_indicators)

    # Score: each hard = 20pts, each soft = 7pts, each real indicator = -8pts
    ai_score = (n_hard * 20) + (n_soft * 7) - (n_real * 8)

    # Also boost score if multiple real indicators are absent
    if n_real <= 1 and n_hard >= 2:
        ai_score += 15  # very few real signals + multiple hard AI signals

    # Verdict thresholds (strict, biased towards real)
    # Need 3+ hard anomalies OR ai_score >= 60 to call AI
    if n_hard >= 3 and ai_score >= 60:
        verdict    = "AI-Generated"
        confidence = min(95, 65 + n_hard * 5 + min(ai_score - 60, 20))
        reasoning  = (
            f"Strong multi-signal forensic evidence of synthetic AI generation ({confidence}% confidence). "
            f"Detected {n_hard} independent hard anomalies: {'; '.join(hard_anomalies[:3])}."
        )
    elif n_hard >= 2 and ai_score >= 50 and n_real <= 1:
        # 2 hard anomalies + very few real signals = likely AI
        verdict    = "Likely AI-Generated"
        confidence = min(80, 55 + n_hard * 5)
        reasoning  = (
            f"Multiple forensic indicators suggest synthetic generation ({confidence}% likelihood). "
            f"Key signals: {'; '.join(hard_anomalies[:2])}. "
            f"Insufficient authentic photographic properties detected."
        )
    elif n_real >= 2 or ai_score <= 10:
        # Enough real signals OR very low AI score → real
        verdict    = "Real Photograph"
        confidence = min(95, 70 + n_real * 5 + max(0, 10 - ai_score))
        reasoning  = (
            f"Forensic analysis finds authentic photographic properties ({confidence}% confidence). "
            + (f"Real indicators: {'; '.join(real_indicators[:3])}." if real_indicators else
               "No conclusive generative artifacts were detected across all 8 forensic signals.")
        )
    else:
        # Ambiguous — default to Real (innocent until proven guilty)
        verdict    = "Real Photograph"
        confidence = 68
        reasoning  = (
            f"Mixed forensic signals; insufficient multi-factor AI evidence (score={ai_score}, hard={n_hard}). "
            f"Defaulting to authentic classification — no conclusive generative synthesis signature."
        )

    return {
        "verdict": verdict,
        "confidence_percentage": confidence,
        "detailed_reasoning": reasoning,
        "visual_inconsistencies": hard_anomalies + soft_anomalies,
        "ai_generation_indicators": real_indicators,
        "spectral_spike_density": spike_density,
        "forensic_scores": {
            "hard_anomalies": n_hard,
            "soft_anomalies": n_soft,
            "real_indicators": n_real,
            "ai_score": ai_score,
            "local_variance_cv": local_var_cv,
            "dct_zero_ratio": round(dct_zero_ratio, 4),
            "max_channel_corr": round(max_corr, 4),
            "flat_texture_ratio": flat_ratio,
        },
        "cv_forensics": suite,
        "detection_engine": "CV Forensic Classifier v2 (8-Signal Multi-Veto)"
    }

