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
# A busy server (GPU full, restarting) is waited for this long before the Mac transcribes instead:
# a minute or two of waiting beats ~40 min of local work for an hour of audio.
WAIT_FOR_SERVER = 600


class RemoteError(Exception):
    """A problem with the remote service, worded for the journalist. `refused`: the key itself was rejected."""

    def __init__(self, message: str, refused: bool = False):
        super().__init__(message)
        self.refused = refused


def clean_url(url: str) -> str:
    url = url.strip().rstrip("/")
    if not url.startswith(("https://", "http://")) or " " in url:
        raise RemoteError("l'adresse doit commencer par https://", refused=True)
    return url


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
            return RemoteError("la clé est refusée par le serveur", refused=True)
        return RemoteError(f"le serveur a répondu par une erreur ({code})")
    return RemoteError("serveur injoignable")


def _busy(error: Exception) -> bool:
    """The server answered but is not ready yet: worth waiting for (no network at all is not)."""
    import httpx

    return isinstance(error, httpx.HTTPStatusError) and error.response.status_code in (429, 500, 502, 503, 504)


def _retry_after(error: Exception) -> float:
    try:
        seconds = float(error.response.headers.get("Retry-After", 30))
    except (AttributeError, ValueError):
        seconds = 30
    return min(max(seconds, 5), 60)


def wait_until_ready(settings: dict, on_wait=lambda seconds_left: None) -> None:
    """Return once the service answers; wait up to WAIT_FOR_SERVER while it is busy; RemoteError otherwise."""
    import httpx

    deadline = time.monotonic() + WAIT_FOR_SERVER
    while True:
        try:
            httpx.get(f"{settings['url']}/models", headers={"Authorization": f"Bearer {settings['key']}"},
                      timeout=httpx.Timeout(15, connect=10)).raise_for_status()
            return
        except httpx.HTTPError as error:
            left = deadline - time.monotonic()
            if not _busy(error):
                raise _explain(error) from error
            if left <= 0:
                raise RemoteError(f"le serveur est resté occupé {WAIT_FOR_SERVER // 60} minutes") from error
            on_wait(left)
            time.sleep(min(_retry_after(error), left))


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
    deadline = time.monotonic() + WAIT_FOR_SERVER
    network_failures = 0
    while True:
        try:
            # a stuck network (hotel Wi-Fi login page…) must fail fast: 10 s to connect, 3 min for the work itself
            response = client.post(f"{settings['url']}/audio/transcriptions", data=data, files=files,
                                   headers={"Authorization": f"Bearer {settings['key']}"},
                                   timeout=httpx.Timeout(180, connect=10))
            response.raise_for_status()
            result = response.json()
            return {"text": result.get("text") or "", "words": result.get("words") or []}
        except httpx.HTTPError as error:
            if _busy(error) and time.monotonic() < deadline:
                time.sleep(_retry_after(error))  # the GPU got busy mid-way: wait, the pieces already done are kept
                continue
            network_failures += not isinstance(error, httpx.HTTPStatusError)
            if 0 < network_failures < 3 and not isinstance(error, httpx.HTTPStatusError):
                time.sleep(2 * network_failures)
                continue
            raise _explain(error) from error
