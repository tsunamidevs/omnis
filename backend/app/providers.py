import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter
from urllib.request import Request, urlopen

from .context import MAX_OUTPUT_TOKENS, MODEL, PROMPT_VERSION, REASONING_EFFORT, Prompt
from .corpus import Corpus
from .models import AnalysisResult
from .validation import validate_citations

PUBLIC_ENDPOINT = "https://api.subq.ai/v1/chat/completions"


class ReplayUnavailable(ValueError):
    pass


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def provenance(prompt: Prompt, mode: str, requested_at: str, elapsed_ms: int, usage=None):
    return {
        "provider": "savant" if mode in {"live", "recorded"} else "local",
        "modelId": MODEL if mode in {"live", "recorded"} else None,
        "mode": mode,
        "strategy": prompt.strategy,
        "corpusHash": prompt.corpus_hash,
        "promptHash": prompt.prompt_hash,
        "selectedSources": list(prompt.ranges),
        "promptVersion": PROMPT_VERSION,
        "requestedAt": requested_at,
        "elapsedMs": elapsed_ms,
        "estimatedInputTokens": prompt.estimated_input_tokens,
        "usage": usage,
    }


def validate_response(data, prompt: Prompt, corpus: Corpus) -> AnalysisResult:
    result = AnalysisResult.model_validate(data)
    if result.snapshotIds != prompt.snapshot_ids:
        raise ValueError("Response snapshot IDs do not match the request")
    validate_citations(result, corpus, prompt.ranges)
    return result


def decode_response(text: str):
    text = text.strip()
    if text.startswith("```json") and text.endswith("```"):
        text = text[7:-3].strip()
    return json.loads(text)


def replay(recordings: Path, prompt: Prompt, corpus: Corpus):
    file = recordings / f"{prompt.prompt_hash}.json"
    if not file.is_file():
        raise ReplayUnavailable("No saved Savant response matches this exact question and corpus")
    data = json.loads(file.read_text(encoding="utf-8"))
    if (
        not isinstance(data, dict) or not isinstance(data.get("provenance"), dict)
        or not isinstance(data.get("responseText"), str)
    ):
        raise ReplayUnavailable("Saved response is incomplete or unavailable")
    original = data["provenance"]
    if any(original.get(key) != value for key, value in {
        "corpusHash": prompt.corpus_hash, "promptHash": prompt.prompt_hash,
        "mode": "live", "modelId": MODEL,
    }.items()):
        raise ReplayUnavailable("Saved response provenance does not match the current request")
    result = validate_response(decode_response(data["responseText"]), prompt, corpus)
    return result, {**original, "mode": "recorded"}


def validate_live_window():
    expires = os.environ.get("OMNIS_LIVE_EXPIRES_UTC")
    try:
        expires_at = datetime.fromisoformat(expires or "")
    except ValueError as exc:
        raise ValueError("Set OMNIS_LIVE_EXPIRES_UTC to the verified zero-cost expiration") from exc
    if expires_at.utcoffset() != timezone.utc.utcoffset(None) or datetime.now(timezone.utc) >= expires_at:
        raise ValueError("Live authorization is expired or does not use UTC")
    if os.environ.get("OMNIS_CONFIRMED_NO_CHARGE") != "1":
        raise ValueError("Live access requires owner verification and OMNIS_CONFIRMED_NO_CHARGE=1")


def live_settings():
    return {"model": MODEL, "max_tokens": MAX_OUTPUT_TOKENS, "reasoning_effort": REASONING_EFFORT}


def live_payload(prompt: Prompt) -> bytes:
    return json.dumps({"messages": prompt.messages, **live_settings()}).encode("utf-8")


def request_live(prompt: Prompt, max_request_bytes: int):
    validate_live_window()
    body = live_payload(prompt)
    if len(body) > max_request_bytes:
        raise ValueError(
            f"JSON payload is {len(body):,} bytes; configured ceiling is {max_request_bytes:,} bytes"
        )
    started_at, started = utc_now(), perf_counter()
    shared_dir = os.environ.get("SAVANT_CLIENT_DIR")
    if shared_dir:
        sys.path.insert(0, str(Path(shared_dir).resolve()))
        try:
            from savant import chat

            text, usage = chat(prompt.messages, retries=1, **live_settings())
        finally:
            sys.path.pop(0)
    else:
        key = os.environ.get("SUBQ_API_KEY")
        if not key:
            raise ValueError("Configure SUBQ_API_KEY or SAVANT_CLIENT_DIR")
        request = Request(
            PUBLIC_ENDPOINT, data=body,
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        )
        with urlopen(request, timeout=1800) as response:
            envelope = json.load(response)
        text = envelope["choices"][0]["message"]["content"]
        usage = envelope.get("usage")

    return text, provenance(prompt, "live", started_at, round((perf_counter() - started) * 1000), usage)
