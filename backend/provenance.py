"""Free metadata signals for images: embedded AI-generation labels, C2PA presence and camera EXIF.

These are *hints*, never proof. A label that says "AI generated" is strong evidence (the tool that made the
file wrote it). The absence of a label proves nothing: screenshots, social-media uploads and messaging apps
strip metadata, and metadata can be forged. Camera EXIF only nudges the score down a little for that reason.

Uses Pillow for EXIF (free, already needed by most Python setups). Real C2PA signature verification needs the
optional `c2pa-python` package (requirements-c2pa.txt); without it we only report that a C2PA manifest is present.
"""
import base64
import binascii
import io
import json

try:
    from PIL import Image
except ImportError:  # Pillow is optional: skip EXIF, keep the byte-level checks
    Image = None

# (lowercase bytes to look for, human description). Specific on purpose, to avoid false positives.
_AI_MARKERS = [
    (b"trainedalgorithmicmedia", "IPTC digital source type: trained algorithmic media (AI-generated)"),
    (b"compositewithtrainedalgorithmicmedia", "IPTC digital source type: composite with AI-generated media"),
    (b"midjourney", "Metadata mentions Midjourney"),
    (b"dall-e", "Metadata mentions DALL-E"),
    (b"dall\xc2\xb7e", "Metadata mentions DALL-E"),
    (b"stable diffusion", "Metadata mentions Stable Diffusion"),
    (b"stablediffusion", "Metadata mentions Stable Diffusion"),
    (b"adobe firefly", "Metadata mentions Adobe Firefly"),
    (b"comfyui", "Metadata mentions ComfyUI"),
    (b"novelai", "Metadata mentions NovelAI"),
]
_AI_SOFTWARE_WORDS = ("midjourney", "dall-e", "dall·e", "stable diffusion", "firefly", "comfyui", "novelai",
                      "dreamstudio", "leonardo", "ideogram", "imagen", "gemini", "openai")

_EXIF_MAKE, _EXIF_MODEL, _EXIF_SOFTWARE, _EXIF_DATETIME = 271, 272, 305, 306
_EXIF_IFD, _EXPOSURE, _FNUMBER, _ISO, _DATETIME_ORIGINAL = 0x8769, 33434, 33437, 34855, 36867
_SCAN_LIMIT = 25 * 1024 * 1024


def _decode(b64):
    try:
        return base64.b64decode(b64, validate=False)
    except (binascii.Error, ValueError):
        return b""


def _text(value):
    if isinstance(value, bytes):
        value = value.decode("utf-8", errors="replace")
    return str(value).strip().strip("\x00") if value is not None else ""


def _exif(data):
    out = {"hasCamera": False, "make": None, "model": None, "software": None, "takenAt": None, "hasExposure": False}
    if Image is None:
        return out, []
    extra_markers = []
    try:
        with Image.open(io.BytesIO(data)) as img:
            exif = img.getexif()
            out["make"] = _text(exif.get(_EXIF_MAKE)) or None
            out["model"] = _text(exif.get(_EXIF_MODEL)) or None
            out["software"] = _text(exif.get(_EXIF_SOFTWARE)) or None
            try:
                ifd = exif.get_ifd(_EXIF_IFD)
            except Exception:
                ifd = {}
            out["takenAt"] = _text(ifd.get(_DATETIME_ORIGINAL) or exif.get(_EXIF_DATETIME)) or None
            out["hasExposure"] = any(k in ifd for k in (_EXPOSURE, _FNUMBER, _ISO))
            out["hasCamera"] = bool(out["make"] or out["model"])
            # PNG text chunks written by image generators (e.g. AUTOMATIC1111 stores "parameters")
            info = {str(k).lower(): _text(v) for k, v in (img.info or {}).items() if isinstance(v, (str, bytes))}
            params = info.get("parameters", "")
            if "steps:" in params.lower() and "sampler:" in params.lower():
                extra_markers.append("PNG text chunk looks like Stable Diffusion generation settings")
    except Exception:
        pass  # not a decodable image, or no EXIF: that is fine
    software = (out["software"] or "").lower()
    if any(word in software for word in _AI_SOFTWARE_WORDS):
        extra_markers.append(f"Software tag names an AI tool: {out['software']}")
    return out, extra_markers


def _c2pa_verify(data):
    """Best-effort signature check with the optional c2pa-python package. -> dict or None when unavailable."""
    try:
        import c2pa  # type: ignore
    except ImportError:
        return None
    for mime in ("image/jpeg", "image/png", "image/webp"):
        try:
            reader = c2pa.Reader(mime, io.BytesIO(data))
            manifest = json.loads(reader.json())
            active = (manifest.get("manifests") or {}).get(manifest.get("active_manifest"), {})
            errors = (manifest.get("validation_status") or [])
            return {
                "verified": not errors,
                "issuer": ((active.get("signature_info") or {}).get("issuer")),
                "generator": active.get("claim_generator"),
                "aiGenerated": "trainedalgorithmicmedia" in json.dumps(manifest).lower(),
            }
        except Exception:
            continue
    return None


def inspect_image(base64_image):
    """-> provenance dict. Never raises: unreadable input just yields 'none'."""
    data = _decode(base64_image or "")[:_SCAN_LIMIT]
    result = {
        "checked": bool(data),
        "c2pa": {"present": False, "verified": None, "issuer": None, "generator": None},
        "exif": {"hasCamera": False, "make": None, "model": None, "software": None, "takenAt": None, "hasExposure": False},
        "aiMarkers": [],
        "verdict": "none",
        "summary": "No usable metadata was found. This says nothing either way: screenshots and social-media uploads strip it.",
    }
    if not data:
        result["summary"] = "The image could not be read for metadata."
        return result

    lower = data.lower()
    markers = [label for needle, label in _AI_MARKERS if needle in lower]

    if b"c2pa" in lower and (b"jumb" in lower or b"cabx" in lower):
        result["c2pa"]["present"] = True
        verified = _c2pa_verify(data)
        if verified:
            result["c2pa"].update(verified)
            if verified.get("aiGenerated"):
                markers.append("C2PA Content Credentials declare AI-generated media")

    exif, exif_markers = _exif(data)
    result["exif"] = exif
    markers += exif_markers
    result["aiMarkers"] = list(dict.fromkeys(markers))

    if result["aiMarkers"]:
        result["verdict"] = "ai_marker"
        result["summary"] = "The file's own metadata says it was made by an AI tool."
    elif exif["hasCamera"] and exif["hasExposure"]:
        result["verdict"] = "camera_metadata"
        who = " ".join(x for x in (exif["make"], exif["model"]) if x)
        result["summary"] = f"Camera metadata present ({who}). Metadata can be forged, so this is only a mild signal."
    elif result["c2pa"]["present"]:
        result["summary"] = "C2PA Content Credentials are attached. Open them in a C2PA viewer to see the edit history."
    return result
