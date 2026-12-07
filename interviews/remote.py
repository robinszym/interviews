"""Transcription by a remote service (OpenAI-compatible, word timestamps), and where its address and key are kept.

The settings live in a file only this Mac user can read; the key is never sent to the web page.
"""

from __future__ import annotations

import json
import os
import subprocess
import tempfile
import time
import wave
from pathlib import Path
from typing import Optional

import numpy as np

APP_HOME = Path(os.environ.get("INTERVIEWS_APP_HOME") or Path.home() / ".qwen-transcribe")
SETTINGS = APP_HOME / "transcription-server.json"
MODEL = "qwen3-asr"


class RemoteError(Exception):
    """A problem with the remote service, worded for the journalist."""


def parse_code(code: str) -> tuple[str, str]:
    """The code Robin sends: the service address and the key, in any order, separated by spaces or lines."""
    parts = code.split()
    url = next((p for p in parts if p.startswith(("https://", "http://"))), None)
    key = next((p for p in parts if not p.startswith(("https://", "http://"))), None)
    if not url or not key:
        raise RemoteError("Le code doit contenir l'adresse du serveur (https://…) et la clé.")
    return url.rstrip("/"), key


def load_settings() -> Optional[dict]:
    try:
        settings = json.loads(SETTINGS.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return None
    return settings if settings.get("url") and settings.get("key") else None


def save_settings(url: str, key: str) -> None:
    APP_HOME.mkdir(parents=True, exist_ok=True)
    tmp = SETTINGS.with_name(SETTINGS.name + ".tmp")
    tmp.write_text(json.dumps({"url": url, "key": key}), encoding="utf-8")
    os.chmod(tmp, 0o600)
    os.replace(tmp, SETTINGS)


def clear_settings() -> None:
    SETTINGS.unlink(missing_ok=True)


def _explain(error: Exception) -> RemoteError:
    import httpx

    if isinstance(error, httpx.HTTPStatusError):
        code = error.response.status_code
        if code in (401, 403):
            return RemoteError("la clé est refusée par le serveur")
        return RemoteError(f"le serveur a répondu par une erreur ({code})")
    return RemoteError("serveur injoignable")


def check(url: str, key: str) -> None:
    """Raise RemoteError unless the service answers and accepts the key (without transcribing anything)."""
    import httpx

    try:
        httpx.get(f"{url}/models", headers={"Authorization": f"Bearer {key}"}, timeout=10).raise_for_status()
    except httpx.HTTPError as error:
        raise _explain(error) from error


def _compressed(samples: np.ndarray, sample_rate: int) -> bytes:
    """The piece as 32 kbit/s AAC: 8× lighter than WAV, same accuracy (measured), much faster on a slow connection."""
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    with tempfile.TemporaryDirectory() as tmp:
        wav, m4a = Path(tmp) / "piece.wav", Path(tmp) / "piece.m4a"
        with wave.open(str(wav), "wb") as out:
            out.setnchannels(1)
            out.setsampwidth(2)
            out.setframerate(sample_rate)
            out.writeframes(pcm)
        subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "32000", str(wav), str(m4a)], check=True, capture_output=True)
        return m4a.read_bytes()


def transcribe_chunk(client, settings: dict, samples: np.ndarray, sample_rate: int) -> dict:
    """One piece of audio -> {"text": punctuated text, "words": [{"word", "start", "end"}]}, times from the piece's start."""
    import httpx

    data = {"model": MODEL, "response_format": "verbose_json", "timestamp_granularities[]": "word"}
    files = {"file": ("piece.m4a", _compressed(samples, sample_rate), "audio/mp4")}
    for attempt in range(3):
        try:
            # a stuck network (hotel Wi-Fi login page…) must fail fast: 10 s to connect, 3 min for the work itself
            response = client.post(f"{settings['url']}/audio/transcriptions", data=data, files=files,
                                   headers={"Authorization": f"Bearer {settings['key']}"},
                                   timeout=httpx.Timeout(180, connect=10))
            response.raise_for_status()
            result = response.json()
            return {"text": result.get("text") or "", "words": result.get("words") or []}
        except httpx.HTTPError as error:
            transient = not isinstance(error, httpx.HTTPStatusError) or error.response.status_code in (429, 500, 502, 503, 504)
            if not transient or attempt == 2:
                raise _explain(error) from error
            time.sleep(2 * (attempt + 1))
    raise RemoteError("serveur injoignable")
