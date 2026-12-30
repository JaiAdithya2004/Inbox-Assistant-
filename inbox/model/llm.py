"""Calls the model (local Ollama, or Gemini if a key is set) and saves every answer on disk."""
import hashlib
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "llm-cache"


def load_env(path=ROOT / ".env"):
    """Reads KEY=value lines from .env. Variables already set in the shell win."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.strip().partition("=")
        if sep and not key.startswith("#"):
            os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


def _post(url, headers, body):
    data = json.dumps(body).encode("utf-8")
    for attempt in range(5):
        request = urllib.request.Request(url, data, {"content-type": "application/json", **headers})
        try:
            with urllib.request.urlopen(request, timeout=600) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            # Free tiers rate-limit and models get briefly overloaded; wait and try again.
            if (error.code == 429 or error.code >= 500) and attempt < 4:
                time.sleep(5 * 2**attempt)
                continue
            raise RuntimeError(f"{error.code} from the model API: {error.read()[:300]!r}") from error


def _gemini(model, system, user, schema):
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not set")
    data = _post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        {"x-goog-api-key": key},
        {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {"temperature": 0, "responseMimeType": "application/json", "responseJsonSchema": schema},
        },
    )
    usage = data.get("usageMetadata", {})
    parts = (data.get("candidates") or [{}])[0].get("content", {}).get("parts", [])
    output_tokens = usage.get("candidatesTokenCount", 0) + usage.get("thoughtsTokenCount", 0)
    return "".join(p.get("text", "") for p in parts), usage.get("promptTokenCount", 0), output_tokens


def _ollama(model, system, user, schema):
    base = os.environ.get("OLLAMA_URL") or "http://127.0.0.1:11434"
    body = {
        "model": model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "format": schema,
        "stream": False,
        "think": False,
        "options": {"temperature": 0, "num_ctx": 4096},
    }
    try:
        data = _post(f"{base}/api/chat", {}, body)
    except OSError as error:
        raise RuntimeError(f'Ollama call failed (is it running, and have you run "ollama pull {model}"?): {error}') from error
    return data["message"]["content"], data.get("prompt_eval_count", 0), data.get("eval_count", 0)


class Llm:
    """Answers are saved by a hash of the whole request, so a fresh clone needs no key and no model."""

    def __init__(self, use_cache=True):
        gemini = ("gemini", os.environ.get("GEMINI_MODEL") or "gemini-3.5-flash-lite")
        local = ("ollama", os.environ.get("OLLAMA_MODEL") or "qwen3.5:4b")
        forced = os.environ.get("LLM_PROVIDER")
        if forced and forced not in ("gemini", "ollama"):
            raise ValueError(f'Unknown LLM_PROVIDER "{forced}"')
        if forced:
            self.live = gemini if forced == "gemini" else local
        else:
            self.live = gemini if os.environ.get("GEMINI_API_KEY") else local
        # Without a key, a saved Gemini answer is still usable.
        self.lookup = [local, gemini] if not forced and self.live == local else [self.live]
        self.name = f"{self.live[0]}:{self.live[1]}"
        self.use_cache = use_cache
        self.calls = []

    @staticmethod
    def _path(target, system, user, schema):
        request = json.dumps([*target, system, user, schema], separators=(",", ":"), ensure_ascii=False)
        return CACHE / f"{hashlib.sha256(request.encode('utf-8')).hexdigest()[:24]}.json"

    def ask(self, system, user, schema, label):
        """Returns the model's answer as parsed JSON."""
        if self.use_cache:
            for target in self.lookup:
                path = self._path(target, system, user, schema)
                if path.exists():
                    hit = json.loads(path.read_text(encoding="utf-8"))
                    self.calls.append({**hit["call"], "label": label, "cached": True})
                    return json.loads(hit["text"])

        started = time.time()
        provider, model = self.live
        text, input_tokens, output_tokens = (_gemini if provider == "gemini" else _ollama)(model, system, user, schema)
        call = {
            "label": label, "model": self.name, "input_tokens": input_tokens, "output_tokens": output_tokens,
            "ms": round((time.time() - started) * 1000), "cached": False,
        }
        self.calls.append(call)
        answer = json.loads(text)
        if self.use_cache:
            CACHE.mkdir(exist_ok=True)
            saved = json.dumps({"call": call, "text": text}, indent=2, ensure_ascii=False)
            self._path(self.live, system, user, schema).write_text(saved, encoding="utf-8", newline="\n")
        return answer
