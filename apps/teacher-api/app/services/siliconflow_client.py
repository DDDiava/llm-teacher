from __future__ import annotations

import asyncio
import json
import logging
import re
import traceback
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable

import httpx

from app.core.errors import AppError, DomainValidationError
from app.core.settings import get_settings, Settings


_logger = logging.getLogger(__name__)


class SiliconFlowClient:
    def __init__(self) -> None:
        self.settings = get_settings()

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.siliconflow_api_key)

    def _headers(self) -> dict[str, str]:
        if not self.is_configured:
            raise DomainValidationError(
                code="SILICONFLOW_NOT_CONFIGURED",
                message="SiliconFlow API key is not configured. Please set SILICONFLOW_API_KEY or LLM_API_KEY.",
            )
        return {
            "Authorization": f"Bearer {self.settings.siliconflow_api_key}",
            "Content-Type": "application/json",
        }

    def _parse_json_message(self, content: str) -> dict[str, Any]:
        payload_text = content.strip()
        if payload_text.startswith("```"):
            payload_text = re.sub(r"^```(?:json)?\s*", "", payload_text)
            payload_text = re.sub(r"\s*```$", "", payload_text)

        try:
            payload = json.loads(payload_text)
        except json.JSONDecodeError:
            start = payload_text.find("{")
            end = payload_text.rfind("}")
            if start == -1 or end == -1 or end <= start:
                raise DomainValidationError(
                    code="SILICONFLOW_JSON_INVALID",
                    message="SiliconFlow chat response did not contain a valid JSON object.",
                )
            payload = json.loads(payload_text[start : end + 1])

        if not isinstance(payload, dict):
            raise DomainValidationError(
                code="SILICONFLOW_JSON_INVALID",
                message="SiliconFlow chat response JSON root must be an object.",
            )
        return payload

    def chat_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.1,
        max_tokens: int = 1600,
        model: str | None = None,
    ) -> dict[str, Any]:
        with httpx.Client(base_url=self.settings.siliconflow_base_url, timeout=45.0) as client:
            response = client.post(
                "/chat/completions",
                headers=self._headers(),
                json={
                    "model": model or self.settings.siliconflow_chat_model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                },
            )
            if response.status_code >= 400:
                raise AppError(
                    code="SILICONFLOW_CHAT_FAILED",
                    message=f"SiliconFlow chat request failed: {response.status_code} {response.text}",
                    status_code=502,
                    retryable=response.status_code >= 500,
                )

            payload = response.json()
            content = payload.get("choices", [{}])[0].get("message", {}).get("content", "")
            if not content:
                raise AppError(
                    code="SILICONFLOW_CHAT_EMPTY",
                    message="SiliconFlow chat request succeeded but returned empty content.",
                    status_code=502,
                    retryable=True,
                )
            return self._parse_json_message(content)

    def embed_texts(self, texts: Iterable[str]) -> list[list[float]]:
        items = [text for text in texts if text and text.strip()]
        if not items:
            return []

        embeddings: list[list[float]] = []
        with httpx.Client(base_url=self.settings.siliconflow_base_url, timeout=60.0) as client:
            for index in range(0, len(items), 16):
                batch = items[index : index + 16]
                response = client.post(
                    "/embeddings",
                    headers=self._headers(),
                    json={
                        "model": self.settings.siliconflow_embedding_model,
                        "input": batch,
                        "encoding_format": "float",
                    },
                )
                if response.status_code >= 400:
                    raise AppError(
                        code="SILICONFLOW_EMBEDDING_FAILED",
                        message=f"SiliconFlow embeddings request failed: {response.status_code} {response.text}",
                        status_code=502,
                        retryable=response.status_code >= 500,
                    )
                payload = response.json()
                data = sorted(payload.get("data", []), key=lambda item: item.get("index", 0))
                embeddings.extend(item.get("embedding", []) for item in data)
        return embeddings

    async def async_chat_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.1,
        max_tokens: int = 600,
        model: str | None = None,
        session: httpx.AsyncClient,
    ) -> dict[str, Any]:
        response = await session.post(
            "/chat/completions",
            headers=self._headers(),
            json={
                "model": model or self.settings.siliconflow_chat_model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": temperature,
                "max_tokens": max_tokens,
            },
        )
        if response.status_code >= 400:
            raise AppError(
                code="SILICONFLOW_CHAT_FAILED",
                message=f"SiliconFlow async chat failed: {response.status_code} {response.text}",
                status_code=502,
                retryable=response.status_code >= 500,
            )
        payload = response.json()
        content = payload.get("choices", [{}])[0].get("message", {}).get("content", "")
        if not content:
            raise AppError(
                code="SILICONFLOW_CHAT_EMPTY",
                message="SiliconFlow async chat returned empty content.",
                status_code=502,
                retryable=True,
            )
        return self._parse_json_message(content)


def _exception_details(exc: BaseException) -> dict[str, Any]:
    return {
        "errorType": type(exc).__name__,
        "error": repr(exc),
        "traceback": "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
    }


def _write_llm_debug(
    debug_dir: Path,
    label: str,
    raw_content: str,
    http_status: int,
    *,
    details: dict[str, Any] | None = None,
) -> None:
    """Write raw LLM response to a timestamped debug file. Silently ignores all errors."""
    try:
        debug_dir.mkdir(parents=True, exist_ok=True)
        ts = datetime.now().strftime("%H%M%S_%f")
        slug = re.sub(r"[^\w-]", "_", label)[:40] if label else "call"
        target = debug_dir / f"{ts}_{slug}.json"
        payload: dict[str, Any] = {"label": label, "httpStatus": http_status, "rawContent": raw_content}
        if details:
            payload.update(details)
        target.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    except Exception:
        pass


async def async_chat_json_raw(
    *,
    settings: Settings,
    session: httpx.AsyncClient,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.1,
    max_tokens: int = 600,
    response_format: dict[str, Any] | None = None,
    debug_dir: Path | None = None,
    debug_label: str = "",
) -> dict[str, Any]:
    """Standalone async helper that does not depend on SiliconFlowClient instance."""
    headers = {
        "Authorization": f"Bearer {settings.siliconflow_api_key}",
        "Content-Type": "application/json",
    }
    body: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if response_format is not None:
        body["response_format"] = response_format
    try:
        response = await session.post(
            "/chat/completions",
            headers=headers,
            json=body,
        )
    except asyncio.CancelledError as exc:
        details = _exception_details(exc)
        if debug_dir is not None:
            _write_llm_debug(
                debug_dir,
                f"{debug_label or 'call'}-transport-error",
                str(exc) or "request cancelled before any HTTP response was received",
                -1,
                details=details,
            )
        _logger.exception(
            "SiliconFlow async chat cancelled before response (label=%s, model=%s, base_url=%s)",
            debug_label or "call",
            model,
            settings.siliconflow_base_url,
        )
        raise
    except httpx.TimeoutException as exc:
        details = _exception_details(exc)
        if debug_dir is not None:
            _write_llm_debug(
                debug_dir,
                f"{debug_label or 'call'}-transport-error",
                str(exc),
                -1,
                details=details,
            )
        _logger.warning(
            "SiliconFlow async chat timed out (label=%s, model=%s, base_url=%s)",
            debug_label or "call",
            model,
            settings.siliconflow_base_url,
        )
        raise
    except Exception as exc:
        details = _exception_details(exc)
        if debug_dir is not None:
            _write_llm_debug(
                debug_dir,
                f"{debug_label or 'call'}-transport-error",
                str(exc),
                -1,
                details=details,
            )
        _logger.exception(
            "SiliconFlow async chat transport error (label=%s, model=%s, base_url=%s)",
            debug_label or "call",
            model,
            settings.siliconflow_base_url,
        )
        raise

    if response.status_code >= 400:
        if debug_dir is not None:
            _write_llm_debug(debug_dir, f"{debug_label or 'call'}-http-error", response.text, response.status_code)
        _logger.error(
            "SiliconFlow async chat HTTP error (label=%s, model=%s, status=%s, body=%s)",
            debug_label or "call",
            model,
            response.status_code,
            response.text[:4000],
        )
        raise AppError(
            code="SILICONFLOW_CHAT_FAILED",
            message=f"SiliconFlow async chat failed: {response.status_code} {response.text}",
            status_code=502,
            retryable=response.status_code >= 500,
        )
    try:
        data = response.json()
    except Exception as exc:
        details = _exception_details(exc)
        if debug_dir is not None:
            _write_llm_debug(
                debug_dir,
                f"{debug_label or 'call'}-json-error",
                response.text,
                response.status_code,
                details=details,
            )
        _logger.exception(
            "SiliconFlow async chat JSON decode error (label=%s, model=%s, status=%s)",
            debug_label or "call",
            model,
            response.status_code,
        )
        raise
    content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
    if debug_dir is not None:
        _write_llm_debug(debug_dir, debug_label, content or "", response.status_code)
    if not content:
        _logger.error(
            "SiliconFlow async chat returned empty content (label=%s, model=%s, status=%s)",
            debug_label or "call",
            model,
            response.status_code,
        )
        raise AppError(
            code="SILICONFLOW_CHAT_EMPTY",
            message="SiliconFlow async chat returned empty content.",
            status_code=502,
            retryable=True,
        )
    # Parse JSON from content
    payload_text = content.strip()
    if payload_text.startswith("```"):
        payload_text = re.sub(r"^```(?:json)?\s*", "", payload_text)
        payload_text = re.sub(r"\s*```$", "", payload_text)
    try:
        result = json.loads(payload_text)
    except json.JSONDecodeError:
        start = payload_text.find("{")
        end = payload_text.rfind("}")
        if start == -1 or end == -1 or end <= start:
            raise DomainValidationError(
                code="SILICONFLOW_JSON_INVALID",
                message="Async chat response did not contain a valid JSON object.",
            )
        result = json.loads(payload_text[start : end + 1])
    if not isinstance(result, dict):
        raise DomainValidationError(
            code="SILICONFLOW_JSON_INVALID",
            message="Async chat response JSON root must be an object.",
        )
    return result
