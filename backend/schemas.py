"""Request validation (Pydantic). Bad input gets a clear 400 before any paid API call is made."""
from functools import wraps
from typing import List, Optional

from flask import jsonify, request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

MAX_TEXT = 200_000        # characters of transcript / article text accepted per request
MAX_IMAGE_B64 = 14_000_000  # ~10 MB image once base64-encoded
MAX_FRAMES = 8


class _Base(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)


class FactCheckRequest(_Base):
    transcript: str = Field(min_length=1, max_length=MAX_TEXT)
    snippets: List[dict] = Field(default_factory=list, max_length=5000)
    sourceLanguageName: Optional[str] = Field(default=None, max_length=80)
    sourceLanguage: Optional[str] = Field(default=None, max_length=20)


class ImageCheckRequest(_Base):
    base64Image: str = Field(min_length=1, max_length=MAX_IMAGE_B64)
    mimeType: str = "image/jpeg"
    imageUrl: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("base64Image")
    @classmethod
    def _strip_data_url(cls, value):
        # accept "data:image/png;base64,AAAA" as well as bare base64
        return value.split(",", 1)[1] if value.startswith("data:") and "," in value else value

    @field_validator("mimeType")
    @classmethod
    def _mime(cls, value):
        return value or "image/jpeg"


class VideoCheckRequest(_Base):
    frames: List[str] = Field(min_length=1, max_length=MAX_FRAMES)
    mimeType: str = "image/jpeg"
    videoUrl: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("frames")
    @classmethod
    def _frames(cls, value):
        cleaned = [f.split(",", 1)[1] if f.startswith("data:") and "," in f else f for f in value]
        if not all(cleaned) or any(len(f) > MAX_IMAGE_B64 for f in cleaned):
            raise ValueError("each frame must be non-empty base64 and under ~10 MB")
        return cleaned


class TikTokRequest(_Base):
    script: str = Field(min_length=1, max_length=MAX_TEXT)


class FeedbackRequest(_Base):
    kind: str = Field(default="claim", pattern="^(claim|image|video|other)$")
    claim: Optional[str] = Field(default=None, max_length=600)
    verdict: Optional[str] = Field(default=None, max_length=30)
    suggestedVerdict: Optional[str] = Field(default=None, pattern="^(TRUE|FALSE|MISLEADING|UNVERIFIABLE)$")
    confidence: Optional[int] = Field(default=None, ge=0, le=100)
    comment: Optional[str] = Field(default=None, max_length=1000)
    videoId: Optional[str] = Field(default=None, max_length=60)
    pipelineVersion: Optional[int] = None


def _message(err):
    first = err.errors()[0]
    where = ".".join(str(p) for p in first["loc"]) or "body"
    return f"Invalid request: {where}: {first['msg']}"


def validated(model):
    """Decorator: parse the JSON body with `model`, pass it to the view as `body`; 400 with a readable error otherwise."""
    def wrap(view):
        @wraps(view)
        def inner(*args, **kwargs):
            data = request.get_json(silent=True)
            if not isinstance(data, dict):
                return jsonify({"error": "Invalid request: body must be a JSON object."}), 400
            try:
                body = model.model_validate(data)
            except ValidationError as err:
                return jsonify({"error": _message(err)}), 400
            return view(*args, body=body, **kwargs)
        return inner
    return wrap
