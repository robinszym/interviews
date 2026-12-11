"""Self-checks for the speaker and editing logic. Run: ~/.qwen-transcribe/venv/bin/python tests/test_logic.py"""

import io
import os
import sys
import tempfile
from pathlib import Path

os.environ["INTERVIEWS_LIBRARY"] = tempfile.mkdtemp()
os.environ["INTERVIEWS_APP_HOME"] = tempfile.mkdtemp()  # never read the real server settings
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
from fastapi.testclient import TestClient

from interviews import pipeline as P, remote, store
from interviews.server import app

# --- cluster_voices: three clear voices -------------------------------------
rng = np.random.default_rng(0)
axes = np.eye(3, 16)
emb = np.concatenate([axes[k] + 0.05 * rng.standard_normal((6, 16)) for k in range(3)])
emb /= np.linalg.norm(emb, axis=1, keepdims=True)
dur = np.full(len(emb), 3.0)
assert len(set(P.cluster_voices(emb, dur).tolist())) == 3, "auto finds the 3 voices"
for k in (1, 2, 3):
    assert len(set(P.cluster_voices(emb, dur, count=k).tolist())) == k, f"count={k} is obeyed"
assert len(set(P.cluster_voices(emb, dur, count=50).tolist())) <= len(emb), "count above the number of sentences is capped"
labels = P.cluster_voices(emb, dur, count=3).tolist()
assert all(len(set(labels[g * 6:(g + 1) * 6])) == 1 for g in range(3)), "each voice stays in one group"

# --- one voice asked for: no question/answer split ------------------------------
S = P.Sentence
speakers, ids = P.name_speakers([S("Bonjour ?", 0, 1), S("Oui.", 1, 2)], [0, 0], split_single=False)
assert [s["name"] for s in speakers] == ["Intervenant"] and ids == ["S0", "S0"]
speakers, ids = P.name_speakers([S("Bonjour ?", 0, 1), S("Oui.", 1, 2)], [0, 0])
assert ids == ["S0", "S1"], "auto mode still splits a single voice on punctuation"

# --- names typed by hand follow their voice --------------------------------------
old_speakers = [{"id": "S0", "name": "Marie", "questions": True}, {"id": "S1", "name": "Paul Rochat", "questions": False}]
new_speakers = [{"id": "S0", "name": "Journaliste", "questions": True}, {"id": "S1", "name": "Invité", "questions": False},
                {"id": "S2", "name": "Invité 2", "questions": False}]
P.carry_names(["S0", "S1", "S1", "S1"], old_speakers, ["S1", "S0", "S0", "S2"], new_speakers)
assert new_speakers[0]["name"] == "Paul Rochat" and new_speakers[1]["name"] == "Marie" and new_speakers[1]["questions"]
assert new_speakers[2]["name"] == "Invité 2", "a voice with no match keeps its default name"

# --- server: folder, block deletion, voices rerun ------------------------------
client = TestClient(app)
os.environ["INTERVIEWS_VERSION"] = "7"
assert client.get("/api/health").json() == {"app": "interviews", "version": 7}, "the server tells its version"
iid = store.create("Entretien.m4a", io.BytesIO(b"audio"))
store.write_transcript(iid, {"speakers": old_speakers, "sentences": [
    {"id": i, "start": i, "end": i + 1, "text": f"Phrase {i}.", "speaker": "S0"} for i in range(4)]})
store.update_status(iid, status="done")

assert P.name_speakers([S("Bonjour ?", 0, 1), S("Oui.", 1, 2)], [0, 1])[0][0]["name"] == "Journaliste", "default name"
client.patch(f"/api/interviews/{iid}", json={"speakers": [{"id": "S1", "name": "Paul Rochat"}]})
assert store.interviewer_name() == "Journaliste", "naming a guest is not remembered"
client.patch(f"/api/interviews/{iid}", json={"speakers": [{"id": "S0", "name": " Claire Martin "}]})
assert P.name_speakers([S("Bonjour ?", 0, 1), S("Oui.", 1, 2)], [0, 1])[0][0]["name"] == "Claire Martin", "the journalist's name is reused"
client.patch(f"/api/interviews/{iid}", json={"speakers": [{"id": "S0", "name": "Marie"}]})
r = client.patch(f"/api/interviews/{iid}", json={"folder": "  Fromage   d'alpage "})
assert r.status_code == 200 and r.json()["folder"] == "Fromage d'alpage"
assert client.get("/api/interviews").json()[0]["folder"] == "Fromage d'alpage"
r = client.patch(f"/api/interviews/{iid}", json={"delete_sentences": [1, 2]})
assert [s["id"] for s in r.json()["sentences"]] == [0, 3], "only the chosen block is removed"
# favorites from older versions (a flag on the sentence) show up as whole-sentence excerpts
t = store.read_transcript(iid); t["sentences"][1]["favorite"] = True; store.write_transcript(iid, t)
r = client.get(f"/api/interviews/{iid}")
assert r.json()["favorites"] == [{"id": "s3", "start": 3, "end": 3, "offset": 0, "text": r.json()["sentences"][1]["text"]}]
excerpt = {"id": "f1", "start": 3, "end": 3, "offset": 4, "text": "mots"}
r = client.patch(f"/api/interviews/{iid}", json={"favorites": [excerpt]})
assert r.json()["favorites"] == [excerpt], "the page's list replaces the old one"
assert "favorite" not in r.json()["sentences"][1], "the old flag is folded into the list"
assert client.patch(f"/api/interviews/{iid}", json={"favorites": [{**excerpt, "text": ""}]}).status_code == 422
r = client.patch(f"/api/interviews/{iid}", json={"favorites": []})
assert r.json()["favorites"] == []
r = client.post(f"/api/interviews/{iid}/restore")
assert [s["id"] for s in r.json()["sentences"]] == [0, 1, 2, 3], "undo puts the block back in place"
assert client.post(f"/api/interviews/{iid}/restore").status_code == 409, "nothing left to undo"

assert client.post(f"/api/interviews/{iid}/speakers", json={"count": 0}).status_code == 400
r = client.post(f"/api/interviews/{iid}/speakers", json={"count": 3})
assert r.status_code == 200 and r.json()["status"] == "queued"
assert store.read_status(iid)["job"] == "voices" and store.read_status(iid)["speakers_count"] == 3
assert client.post(f"/api/interviews/{iid}/speakers", json={"count": 2}).status_code == 409, "not while it is queued"

# --- remote service: the code to paste, and matching its timed words to the punctuated text ---
assert remote.clean_url(" https://speech.example.org/v1/ ") == "https://speech.example.org/v1"
for bad in ("", "speech.example.org/v1", "https://a b"):
    try:
        remote.clean_url(bad)
        raise AssertionError(f"accepted {bad!r}")
    except remote.RemoteError as error:
        assert error.refused
tokens = "Bonjour, merci d'avoir accepté. « Pouvez-vous » présenter ?".split()
service = [{"word": w} for w in ["Bonjour", "merci", "d'avoir", "accepté", "Pouvez", "vous", "présenter"]]
assert P.units_from_service(tokens, service) == [1, 1, 1, 1, 0, 2, 0, 1, 0], P.units_from_service(tokens, service)
words = P.timed_words(" ".join(tokens), P.units_from_service(tokens, service),
                      [P._Timed(i, i + 0.5) for i in range(len(service))], 10.0, 20.0)
assert [w.text for w in words] == ["Bonjour,", "merci", "d'avoir", "accepté.", "« Pouvez-vous »", "présenter ?"]
assert words[4].start == 14.0 and words[4].end == 15.5, "a split word spans its two timed parts"

settings_url = "/api/settings/transcription"
assert client.get(settings_url).json() == {"configured": False, "url": None}
assert client.post(f"{settings_url}/test").status_code == 409, "nothing to test yet"
assert client.put(settings_url, json={"url": "pas une adresse", "key": "k"}).status_code == 400
assert client.put(settings_url, json={"url": "https://speech.example.org/v1"}).status_code == 400, "a key is needed"
r = client.put(settings_url, json={"url": "http://127.0.0.1:9/v1", "key": "secret-key"})
assert r.status_code == 200 and r.json()["configured"] and "ne répond pas" in r.json()["warning"], "saved even while the server is down"
r = client.put(settings_url, json={"url": "http://127.0.0.1:9/v1/", "key": ""})
assert r.status_code == 200 and remote.load_settings() == {"url": "http://127.0.0.1:9/v1", "key": "secret-key"}, "empty key keeps the saved one"
assert "secret-key" not in client.get(settings_url).text, "the key never reaches the page"
assert client.delete(settings_url).json()["configured"] is False
local = store.create("Sensible.m4a", io.BytesIO(b"audio"), local_only=True)
assert store.read_status(local)["local_only"] is True

# --- waiting for a busy server (simulated answers, no real waiting) ---
import httpx

def answer(code, retry_after=None):
    headers = {"Retry-After": retry_after} if retry_after else {}
    return httpx.Response(code, headers=headers, json={}, request=httpx.Request("GET", "https://speech.example.org/v1/models"))

def replay(answers):
    def fake(*args, **kwargs):
        a = answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return a
    return fake

real_get, real_sleep, slept = httpx.get, remote.time.sleep, []
remote.time.sleep = slept.append
server = {"url": "https://speech.example.org/v1", "key": "k"}
try:
    waits = []
    httpx.get = replay([answer(503, "20"), answer(503), answer(200)])
    remote.wait_until_ready(server, waits.append)
    assert len(waits) == 2 and slept[:2] == [20.0, 30], (waits, slept)

    for failure in (answer(401), httpx.ConnectError("no route")):
        httpx.get = replay([failure])
        try:
            remote.wait_until_ready(server)
            raise AssertionError("should give up at once")
        except remote.RemoteError:
            pass

    remote.WAIT_FOR_SERVER = 0
    httpx.get = replay([answer(503)])
    try:
        remote.wait_until_ready(server)
        raise AssertionError("should give up after the deadline")
    except remote.RemoteError as error:
        assert "occupé" in str(error)
    remote.WAIT_FOR_SERVER = 600

    class Client:
        def __init__(self, answers): self.post = replay(answers)
    ok = httpx.Response(200, json={"text": "Bonjour.", "words": [{"word": "Bonjour", "start": 0, "end": 0.5}]},
                        request=httpx.Request("POST", "https://speech.example.org/v1/audio/transcriptions"))
    piece = remote.transcribe_chunk(Client([answer(503, "5"), ok]), server, np.zeros(16000, dtype=np.float32), 16000)
    assert piece["text"] == "Bonjour.", "a piece refused while the GPU is busy is retried"
finally:
    httpx.get, remote.time.sleep = real_get, real_sleep

print("tous les tests passent")
