"""Validate discussion image attachments before storing them with their entry."""

from __future__ import annotations

import base64
import binascii
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, StringConstraints

IMAGE_LIMIT = 2 * 1024 * 1024
ENCODED_LIMIT = ((IMAGE_LIMIT + 2) // 3) * 4


class ImageInput(BaseModel):
    id: UUID
    data: Annotated[str, StringConstraints(min_length=1, max_length=ENCODED_LIMIT)]


@dataclass(frozen=True)
class DiscussionImage:
    id: str
    media_type: str
    data: bytes


def decode_image(image: ImageInput) -> DiscussionImage:
    try:
        data = base64.b64decode(image.data, validate=True)
    except (ValueError, binascii.Error):
        raise HTTPException(422, "invalid image encoding") from None
    if not data or len(data) > IMAGE_LIMIT:
        raise HTTPException(422, "each image must be at most 2 MiB")
    if data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR":
        media_type = "image/png"
    elif data.startswith(b"\xff\xd8\xff"):
        media_type = "image/jpeg"
    elif data.startswith((b"GIF87a", b"GIF89a")) and len(data) >= 13:
        media_type = "image/gif"
    elif data.startswith(b"RIFF") and data[8:16] in (b"WEBPVP8 ", b"WEBPVP8L", b"WEBPVP8X"):
        media_type = "image/webp"
    else:
        raise HTTPException(422, "only PNG, JPEG, GIF and WebP images are supported")
    return DiscussionImage(str(image.id), media_type, data)
