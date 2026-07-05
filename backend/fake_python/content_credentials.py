"""
TruthLens Content Credentials & Generative Provenance Verification Module
Inspects images for C2PA manifests, IPTC DigitalSourceType standards,
XMP generative provenance, and AI generation metadata signatures (DALL-E, Midjourney,
Adobe Firefly, Stable Diffusion, ComfyUI, Google Imagen, Bing Creator).
"""

import io
import re
import json
from typing import Dict, Any, Optional
from PIL import Image, ExifTags

# Known AI generators and indicators
AI_TOOL_PATTERNS = [
    (r"dall[-_\s]?e(\s?3)?", "DALL-E"),
    (r"midjourney", "Midjourney"),
    (r"adobe\s*firefly", "Adobe Firefly"),
    (r"stable\s*diffusion", "Stable Diffusion"),
    (r"comfyui", "ComfyUI"),
    (r"bing\s*image\s*creator", "Bing Image Creator"),
    (r"novelai", "NovelAI"),
    (r"flux(\.1)?", "FLUX"),
    (r"ideogram", "Ideogram"),
    (r"leonardo\.?ai", "Leonardo.Ai"),
    (r"automatic1111", "AUTOMATIC1111 WebUI"),
    (r"invokeai", "InvokeAI"),
]

# IPTC standard AI digital source types
IPTC_AI_SOURCES = [
    "http://cv.iptc.org/newscodes/digitalsourcetype/trainedalgorithmicmedia",
    "trainedalgorithmicmedia",
    "http://cv.iptc.org/newscodes/digitalsourcetype/compositewithtrainedalgorithmicmedia",
    "compositewithtrainedalgorithmicmedia",
    "c2pa.trainedalgorithmicmedia"
]


def check_c2pa_jumbf(raw_bytes: bytes) -> Optional[Dict[str, Any]]:
    """
    Scans raw bytes for C2PA JUMBF (ISO/IEC 19566-5) boxes and assertions.
    C2PA stores cryptographic manifests in JPEG APP11 (0xFFEB) or PNG/WebP JUMBF boxes.
    """
    raw_lower = raw_bytes[:1000000].lower() # Inspect first 1MB of header & manifests

    # Check for C2PA markers
    has_jumbf = b"jumb" in raw_lower
    has_c2pa = b"c2pa" in raw_lower or b"c2pa.claim" in raw_lower or b"c2pa.assertions" in raw_lower

    if has_c2pa or (has_jumbf and (b"c2pa" in raw_lower or b"contentcredentials" in raw_lower)):
        # Check if manifest asserts generative origin
        is_generative = False
        tool = "C2PA Verified AI Model"
        details = []

        for iptc_src in IPTC_AI_SOURCES:
            if iptc_src.encode("utf-8") in raw_lower:
                is_generative = True
                details.append("IPTC DigitalSourceType asserts: trainedAlgorithmicMedia (C2PA standard)")
                break

        if b"c2pa.ai_generative" in raw_lower or b"c2pa.created" in raw_lower:
            is_generative = True
            details.append("C2PA assertion: c2pa.ai_generative detected in manifest")

        # Extract specific generator if mentioned
        for pattern, name in AI_TOOL_PATTERNS:
            if re.search(pattern.encode("utf-8"), raw_lower):
                tool = name
                is_generative = True
                details.append(f"C2PA claim generator identifies tool as: {name}")
                break

        if is_generative:
            return {
                "detected": True,
                "is_ai": True,
                "standard": "C2PA (Coalition for Content Provenance and Authenticity)",
                "generator_tool": tool,
                "details": "; ".join(details) or "Cryptographically signed C2PA manifest confirms generative media origin."
            }

    return None


def check_xmp_and_iptc(pil_img: Image.Image, raw_bytes: bytes) -> Optional[Dict[str, Any]]:
    """
    Inspects XMP (Extensible Metadata Platform) XML packets and IPTC metadata.
    Used by Adobe Firefly, DALL-E, Google Imagen, and Midjourney to declare AI origin.
    """
    # 1. Search in raw bytes for XMP packet
    xmp_start = raw_bytes.find(b"<x:xmpmeta")
    if xmp_start == -1:
        xmp_start = raw_bytes.find(b"<?xpacket")

    xmp_text = ""
    if xmp_start != -1:
        xmp_end = raw_bytes.find(b"</x:xmpmeta>", xmp_start)
        if xmp_end != -1:
            xmp_text = raw_bytes[xmp_start:xmp_end + 12].decode("utf-8", errors="ignore").lower()
        else:
            xmp_text = raw_bytes[xmp_start:xmp_start + 65536].decode("utf-8", errors="ignore").lower()

    # Also check Pillow info dict
    if "xmp" in pil_img.info:
        xmp_val = pil_img.info["xmp"]
        if isinstance(xmp_val, bytes):
            xmp_text += " " + xmp_val.decode("utf-8", errors="ignore").lower()
        elif isinstance(xmp_val, str):
            xmp_text += " " + xmp_val.lower()

    if xmp_text:
        # Check for IPTC DigitalSourceType
        for iptc in IPTC_AI_SOURCES:
            if iptc in xmp_text:
                # Find generator tool if present
                tool = "Generative AI Model"
                for pattern, name in AI_TOOL_PATTERNS:
                    if re.search(pattern, xmp_text):
                        tool = name
                        break
                return {
                    "detected": True,
                    "is_ai": True,
                    "standard": "IPTC / XMP DigitalSourceType Standard",
                    "generator_tool": tool,
                    "details": f"XMP metadata explicitly specifies DigitalSourceType: trainedAlgorithmicMedia ({tool})"
                }

        # Check for explicit software / creator mentions
        for pattern, name in AI_TOOL_PATTERNS:
            if re.search(r"(creatortool|credit|creator|software|agent)[\"':>\s]+[^<\"']*?" + pattern, xmp_text):
                return {
                    "detected": True,
                    "is_ai": True,
                    "standard": "XMP Provenance Metadata",
                    "generator_tool": name,
                    "details": f"XMP header credits generative software: {name}"
                }

    return None


def check_png_chunks(pil_img: Image.Image) -> Optional[Dict[str, Any]]:
    """
    Inspects PNG text chunks (tEXt, iTXt, zTXt).
    Stable Diffusion, Automatic1111, ComfyUI, and Midjourney embed generation parameters here.
    """
    if not hasattr(pil_img, "text") or not pil_img.text:
        return None

    text_chunks = pil_img.text
    for key, val in text_chunks.items():
        k_lower = str(key).lower()
        v_lower = str(val).lower()

        # Check for Stable Diffusion / ComfyUI parameters
        if k_lower in ["parameters", "prompt", "workflow", "generation_data", "sd-metadata"]:
            # Check for characteristic SD prompt patterns
            if any(term in v_lower for term in ["steps:", "sampler:", "cfg scale:", "seed:", "model hash:", "clip skip:"]):
                return {
                    "detected": True,
                    "is_ai": True,
                    "standard": "PNG Generative Chunk (SD / WebUI Manifest)",
                    "generator_tool": "Stable Diffusion / ComfyUI",
                    "details": f"PNG '{key}' chunk contains full generative synthesis parameters (Steps, Sampler, CFG, Seed)."
                }
            if "prompt" in k_lower and len(v_lower) > 10:
                return {
                    "detected": True,
                    "is_ai": True,
                    "standard": "PNG Generative Chunk",
                    "generator_tool": "Generative Diffusion Model",
                    "details": f"PNG text chunk contains raw latent synthesis prompt: '{val[:80]}...'"
                }

        # Check for tool name in software tag
        if k_lower in ["software", "agent", "source"]:
            for pattern, name in AI_TOOL_PATTERNS:
                if re.search(pattern, v_lower):
                    return {
                        "detected": True,
                        "is_ai": True,
                        "standard": "PNG Metadata Header",
                        "generator_tool": name,
                        "details": f"PNG header explicitly identifies generating software: {name}"
                    }

    return None


def check_exif(pil_img: Image.Image) -> Optional[Dict[str, Any]]:
    """
    Inspects standard EXIF tags (Software, ImageDescription, UserComment).
    """
    try:
        exif = pil_img.getexif()
        if not exif:
            return None

        for tag_id, value in exif.items():
            tag_name = ExifTags.TAGS.get(tag_id, str(tag_id)).lower()
            val_str = str(value).lower()

            if tag_name in ["software", "imagedescription", "usercomment", "artist", "copyright"]:
                for pattern, name in AI_TOOL_PATTERNS:
                    if re.search(pattern, val_str):
                        return {
                            "detected": True,
                            "is_ai": True,
                            "standard": f"EXIF Header ({tag_name.title()})",
                            "generator_tool": name,
                            "details": f"EXIF {tag_name} tag contains generative provenance: '{str(value)[:100]}'"
                        }
    except Exception:
        pass

    return None


def inspect_content_credentials(raw_bytes: bytes) -> Dict[str, Any]:
    """
    Main entry point: Inspects an image for Content Credentials & Generative Provenance.
    
    Order of Verification:
    1. C2PA JUMBF Manifests (C2PA open standard)
    2. IPTC / XMP DigitalSourceType (Google, Adobe, OpenAI standard)
    3. PNG Text Chunks (Stable Diffusion, ComfyUI, Midjourney)
    4. EXIF Provenance Tags
    
    Returns:
        dict: {"detected": bool, "is_ai": bool, "standard": str, "generator_tool": str, "details": str}
    """
    # 1. C2PA raw byte inspection (fastest, covers JPEG APP11 / JUMBF)
    c2pa_res = check_c2pa_jumbf(raw_bytes)
    if c2pa_res:
        return c2pa_res

    # Open with PIL for structured metadata parsing
    try:
        with Image.open(io.BytesIO(raw_bytes)) as pil_img:
            # 2. XMP / IPTC standard check
            xmp_res = check_xmp_and_iptc(pil_img, raw_bytes)
            if xmp_res:
                return xmp_res

            # 3. PNG generative chunks (Stable Diffusion / ComfyUI)
            png_res = check_png_chunks(pil_img)
            if png_res:
                return png_res

            # 4. EXIF tags
            exif_res = check_exif(pil_img)
            if exif_res:
                return exif_res

    except Exception as e:
        # If PIL fails to decode, fallback silently
        pass

    return {
        "detected": False,
        "is_ai": False,
        "standard": "None",
        "generator_tool": "Unknown",
        "details": "No Content Credentials, C2PA manifests, or generative metadata detected."
    }
