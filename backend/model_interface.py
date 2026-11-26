"""Pluggable classifier interface ensuring transparent reporting of model capabilities.

Notice:
- No local fine-tuned IndicBERT or XLM-RoBERTa fake-news classification weights exist in this repository.
- LocalTransformerAdapter refuses to emit fake classification predictions if trained weights are absent.
- GeminiClassifierAdapter invokes the live Gemini API via server-side GEMINI_API_KEY, performing
  instruction-tuned zero-shot misinformation and claim plausibility assessment.
"""

from __future__ import annotations

import json
import os
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx


PRIMARY_GEMINI_MODEL = "gemini-4-hydrogen"
FALLBACK_GEMINI_MODEL = "gemini-3.1-flash-lite"

ALLOWED_LABELS = {
    "Likely Genuine",
    "Likely Misleading",
    "Likely Fake",
    "Inconclusive",
}

ALLOWED_CATEGORIES = {
    "Politics",
    "Health",
    "Finance",
    "Science & Tech",
    "Climate",
    "Entertainment",
}


class ModelUnavailableError(RuntimeError):
    def __init__(self, message: str, status_code: int = 503, code: str = "MODEL_UNAVAILABLE") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code


class BaseClassifierAdapter(ABC):
    """Interface for text misinformation classifiers."""

    @abstractmethod
    def status_summary(self) -> Dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    async def analyze_content(
        self,
        *,
        mode: str,
        normalized_text: str,
        detected_language: str,
        detected_script: str,
        translate_to_english: bool,
        preferred_category: Optional[str] = None,
        title: Optional[str] = None,
        source_url: Optional[str] = None,
        publisher: Optional[str] = None,
        author: Optional[str] = None,
        published_date: Optional[str] = None,
    ) -> Dict[str, Any]:
        raise NotImplementedError


class LocalTransformerAdapter(BaseClassifierAdapter):
    """Prepared adapter for a fine-tuned IndicBERT or XLM-RoBERTa classification checkpoint.

    Strictly checks for real trained weights on disk before enabling inference.
    """

    def __init__(self, checkpoint_dir: Optional[str] = None) -> None:
        self.checkpoint_dir = (checkpoint_dir or os.getenv("HF_FAKE_NEWS_MODEL_PATH", "")).strip()

    def has_trained_checkpoint(self) -> bool:
        if not self.checkpoint_dir:
            return False
        path = Path(self.checkpoint_dir)
        if not path.is_dir():
            return False
        has_config = (path / "config.json").is_file()
        has_weights = any(
            (path / fname).is_file()
            for fname in ("model.safetensors", "pytorch_model.bin", "tf_model.h5")
        )
        return has_config and has_weights

    def status_summary(self) -> Dict[str, Any]:
        available = self.has_trained_checkpoint()
        return {
            "adapter": "LocalTransformerAdapter (IndicBERT / XLM-RoBERTa slot)",
            "trainedCheckpointAvailable": available,
            "checkpointPath": self.checkpoint_dir or None,
            "status": (
                "Checkpoint detected on disk"
                if available
                else "Not active — no fine-tuned IndicBERT / XLM-RoBERTa checkpoint weights exist in repository"
            ),
        }

    async def analyze_content(self, **kwargs: Any) -> Dict[str, Any]:
        raise ModelUnavailableError(
            "No trained IndicBERT or XLM-RoBERTa fake-news classification checkpoint is configured "
            "(HF_FAKE_NEWS_MODEL_PATH is unset or missing config/weights). Cannot emit classifier predictions without real trained weights.",
            status_code=503,
            code="TRAINED_CHECKPOINT_MISSING",
        )


class GeminiClassifierAdapter(BaseClassifierAdapter):
    """Live server-side Gemini REST adapter performing instruction-tuned zero-shot assessment."""

    def __init__(self) -> None:
        self.primary_model = PRIMARY_GEMINI_MODEL
        self.fallback_model = FALLBACK_GEMINI_MODEL

    @staticmethod
    def _api_key() -> str:
        key = (os.getenv("GEMINI_API_KEY") or "").strip()
        if not key or key == "MY_GEMINI_API_KEY":
            raise ModelUnavailableError(
                "GEMINI_API_KEY is not configured in server environment.",
                status_code=503,
                code="GEMINI_KEY_MISSING",
            )
        return key

    def status_summary(self) -> Dict[str, Any]:
        key = (os.getenv("GEMINI_API_KEY") or "").strip()
        configured = bool(key and key != "MY_GEMINI_API_KEY")
        return {
            "adapter": "GeminiClassifierAdapter",
            "modelName": self.primary_model,
            "fallbackModel": self.fallback_model,
            "modelVersion": "v1beta",
            "modelTrainedStatus": "instruction_tuned_zero_shot",
            "confidenceType": "llm_self_reported_score",
            "configured": configured,
            "note": (
                "Instruction-tuned LLM performing zero-shot linguistic & claim plausibility evaluation "
                "(not fine-tuned on domain fake-news classification weights)."
            ),
        }

    @staticmethod
    def _response_schema() -> Dict[str, Any]:
        return {
            "type": "OBJECT",
            "properties": {
                "overallClassification": {
                    "type": "STRING",
                    "enum": ["Likely Genuine", "Likely Misleading", "Likely Fake", "Inconclusive"],
                },
                "confidenceScore": {"type": "NUMBER"},
                "sensationalismScore": {"type": "NUMBER"},
                "detectedLanguage": {"type": "STRING"},
                "suggestedCategory": {
                    "type": "STRING",
                    "enum": [
                        "Politics",
                        "Health",
                        "Finance",
                        "Science & Tech",
                        "Climate",
                        "Entertainment",
                    ],
                },
                "headlineSummary": {"type": "STRING"},
                "explanation": {"type": "STRING"},
                "supportingEvidence": {"type": "ARRAY", "items": {"type": "STRING"}},
                "extractedClaims": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "claim": {"type": "STRING"},
                            "claimType": {"type": "STRING"},
                            "verificationStatus": {"type": "STRING"},
                        },
                        "required": ["claim", "claimType", "verificationStatus"],
                    },
                },
                "namedEntities": {"type": "ARRAY", "items": {"type": "STRING"}},
                "datesFound": {"type": "ARRAY", "items": {"type": "STRING"}},
                "numbersFound": {"type": "ARRAY", "items": {"type": "STRING"}},
                "suspiciousPhrases": {"type": "ARRAY", "items": {"type": "STRING"}},
                "riskIndicators": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "indicator": {"type": "STRING"},
                            "severity": {"type": "STRING", "enum": ["low", "medium", "high"]},
                            "rationale": {"type": "STRING"},
                        },
                        "required": ["indicator", "severity", "rationale"],
                    },
                },
                "importantTokens": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "token": {"type": "STRING"},
                            "weight": {"type": "NUMBER"},
                            "frequency": {"type": "INTEGER"},
                        },
                        "required": ["token", "weight", "frequency"],
                    },
                },
                "englishTranslation": {"type": "STRING"},
                "factCheckBoundary": {"type": "STRING"},
            },
            "required": [
                "overallClassification",
                "confidenceScore",
                "sensationalismScore",
                "detectedLanguage",
                "suggestedCategory",
                "headlineSummary",
                "explanation",
                "supportingEvidence",
                "extractedClaims",
                "namedEntities",
                "datesFound",
                "numbersFound",
                "suspiciousPhrases",
                "riskIndicators",
                "importantTokens",
                "englishTranslation",
                "factCheckBoundary",
            ],
        }

    async def _invoke_gemini(
        self,
        *,
        model: str,
        prompt_text: str,
        system_instruction: str,
        schema: Dict[str, Any],
        timeout_sec: float,
    ) -> Dict[str, Any]:
        api_key = self._api_key()
        endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        generation_config: Dict[str, Any] = {
            "responseMimeType": "application/json",
            "responseSchema": schema,
        }
        if model == self.primary_model:
            generation_config["thinkingConfig"] = {"thinkingLevel": "LOW"}

        body = {
            "systemInstruction": {"parts": [{"text": system_instruction}]},
            "contents": [{"role": "user", "parts": [{"text": prompt_text}]}],
            "generationConfig": generation_config,
        }

        async with httpx.AsyncClient(timeout=timeout_sec) as client:
            resp = await client.post(
                endpoint,
                headers={
                    "Content-Type": "application/json",
                    "x-goog-api-key": api_key,
                    "User-Agent": "aistudio-build",
                },
                json=body,
            )

        if resp.status_code >= 400:
            raise ModelUnavailableError(
                f"Gemini API HTTP {resp.status_code}: {resp.text[:300]}",
                status_code=resp.status_code if resp.status_code in (400, 403, 404, 429) else 502,
                code="GEMINI_HTTP_ERROR",
            )

        payload = resp.json()
        candidates = payload.get("candidates") or []
        if not candidates:
            raise ModelUnavailableError("Gemini returned no candidates.", 502, "EMPTY_CANDIDATES")
        parts = ((candidates[0].get("content") or {}).get("parts")) or []
        raw_text = "".join(str(p.get("text") or "") for p in parts).strip()
        if not raw_text:
            raise ModelUnavailableError("Gemini returned empty response text.", 502, "EMPTY_GEMINI_TEXT")

        try:
            return json.loads(raw_text)
        except json.JSONDecodeError as exc:
            raise ModelUnavailableError(
                f"Gemini returned malformed JSON: {exc}",
                status_code=502,
                code="INVALID_GEMINI_JSON",
            ) from exc

    async def translate_text(
        self,
        *,
        text: str,
        source_language: str,
        target_language: str = "English",
    ) -> Dict[str, Any]:
        schema = {
            "type": "OBJECT",
            "properties": {
                "translatedText": {"type": "STRING"},
                "detectedSourceLanguage": {"type": "STRING"},
                "notes": {"type": "STRING"},
            },
            "required": ["translatedText", "detectedSourceLanguage"],
        }
        prompt = (
            f"Translate the following text accurately from {source_language} into {target_language}.\n"
            "Preserve named entities, numbers, claims, tone, and punctuation faithfully.\n\n"
            f"TEXT:\n{text[:15000]}"
        )
        sys_inst = (
            "You are a precise multilingual news translator supporting English, Telugu, Hindi, Tamil, "
            "Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, and Urdu. Return only JSON."
        )

        used_model = self.primary_model
        try:
            parsed = await self._invoke_gemini(
                model=self.primary_model,
                prompt_text=prompt,
                system_instruction=sys_inst,
                schema=schema,
                timeout_sec=10.0,
            )
        except Exception:
            used_model = self.fallback_model
            parsed = await self._invoke_gemini(
                model=self.fallback_model,
                prompt_text=prompt,
                system_instruction=sys_inst,
                schema=schema,
                timeout_sec=14.0,
            )

        return {
            "translatedText": str(parsed.get("translatedText") or "").strip(),
            "sourceLanguage": str(parsed.get("detectedSourceLanguage") or source_language),
            "targetLanguage": target_language,
            "model": used_model,
            "engine": f"Gemini API ({used_model})",
            "notes": parsed.get("notes"),
        }

    async def analyze_content(
        self,
        *,
        mode: str,
        normalized_text: str,
        detected_language: str,
        detected_script: str,
        translate_to_english: bool,
        preferred_category: Optional[str] = None,
        title: Optional[str] = None,
        source_url: Optional[str] = None,
        publisher: Optional[str] = None,
        author: Optional[str] = None,
        published_date: Optional[str] = None,
    ) -> Dict[str, Any]:
        bounded = normalized_text.strip()[:14000]
        if not bounded:
            raise ModelUnavailableError("Content for analysis cannot be empty.", 400, "EMPTY_TEXT")

        context_lines = [
            f"Modality: {'Public News Article URL' if mode == 'url' else 'Multilingual Text Submission'}",
            f"Source URL: {source_url}" if source_url else "",
            f"Publisher / Domain: {publisher}" if publisher else "",
            f"Author Metadata: {author}" if author else "",
            f"Publication Date Metadata: {published_date}" if published_date else "",
            f"Title / Headline: {title}" if title else "",
            f"Detected Language & Script: {detected_language} ({detected_script})",
            f"English Translation Requested: {'YES' if translate_to_english else 'NO'}",
            "",
            "ORIGINAL CONTENT (preserve original Unicode script verbatim in quotes/phrases):",
            bounded,
        ]
        prompt_text = "\n".join(line for line in context_lines if line != "")

        system_instruction = "\n".join(
            [
                "You are an academic misinformation analyst evaluating news text across English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, and Urdu.",
                "CRITICAL EPISTEMIC RULES:",
                '1. Classify overallClassification strictly as one of: "Likely Genuine", "Likely Misleading", "Likely Fake", or "Inconclusive".',
                '2. Do NOT classify a news item as "Likely Fake" solely because it uses urgent or sensational phrasing.',
                "3. Evaluate factual plausibility, specificity of institutional attribution, internal consistency, sourcing quality, and deceptive cues.",
                '4. If claims cannot be verified from the text alone and show neither clear fabrication nor corroboration, use "Inconclusive" or "Likely Misleading".',
                "5. Distinguish AI linguistic & plausibility assessment from independently verified primary-source facts in factCheckBoundary and explanation.",
                "6. Extract claims, named entities, dates, numbers, and suspicious phrases verbatim in original script.",
                "7. If English Translation Requested is YES and content is non-English, provide englishTranslation; otherwise empty string.",
            ]
        )

        used_model = self.primary_model
        try:
            parsed = await self._invoke_gemini(
                model=self.primary_model,
                prompt_text=prompt_text,
                system_instruction=system_instruction,
                schema=self._response_schema(),
                timeout_sec=14.0,
            )
        except ModelUnavailableError as err:
            if err.status_code in (400, 403):
                raise
            used_model = self.fallback_model
            parsed = await self._invoke_gemini(
                model=self.fallback_model,
                prompt_text=prompt_text,
                system_instruction=system_instruction,
                schema=self._response_schema(),
                timeout_sec=18.0,
            )
        except Exception:
            used_model = self.fallback_model
            parsed = await self._invoke_gemini(
                model=self.fallback_model,
                prompt_text=prompt_text,
                system_instruction=system_instruction,
                schema=self._response_schema(),
                timeout_sec=18.0,
            )

        raw_label = str(parsed.get("overallClassification") or "Inconclusive")
        label = raw_label if raw_label in ALLOWED_LABELS else "Inconclusive"

        confidence = round(max(0.0, min(100.0, float(parsed.get("confidenceScore") or 65.0))), 1)
        sensationalism = round(max(0.0, min(100.0, float(parsed.get("sensationalismScore") or 30.0))), 1)

        raw_cat = str(preferred_category or parsed.get("suggestedCategory") or "Politics")
        category = raw_cat if raw_cat in ALLOWED_CATEGORIES else "Politics"

        translation = None
        if translate_to_english and detected_language != "English":
            candidate_tr = str(parsed.get("englishTranslation") or "").strip()
            if candidate_tr:
                translation = candidate_tr

        return {
            "classification": label,
            "assessmentLabel": label,
            "confidence": confidence,
            "confidenceType": "llm_self_reported_score",
            "sensationalismScore": sensationalism,
            "detectedLanguage": str(parsed.get("detectedLanguage") or detected_language),
            "suggestedCategory": category,
            "headlineSummary": str(parsed.get("headlineSummary") or title or bounded[:80]).strip(),
            "explanation": str(parsed.get("explanation") or "").strip(),
            "supportingEvidence": [
                str(x).strip() for x in (parsed.get("supportingEvidence") or []) if str(x).strip()
            ][:10],
            "extractedClaims": [
                {
                    "claim": str(item.get("claim") or "").strip(),
                    "claimType": str(item.get("claimType") or "Declarative Claim").strip(),
                    "verificationStatus": str(
                        item.get("verificationStatus") or "Requires independent primary-source verification"
                    ).strip(),
                }
                for item in (parsed.get("extractedClaims") or [])
                if isinstance(item, dict) and str(item.get("claim") or "").strip()
            ][:12],
            "namedEntities": [
                str(x).strip() for x in (parsed.get("namedEntities") or []) if str(x).strip()
            ][:20],
            "datesFound": [str(x).strip() for x in (parsed.get("datesFound") or []) if str(x).strip()][:15],
            "numbersFound": [
                str(x).strip() for x in (parsed.get("numbersFound") or []) if str(x).strip()
            ][:20],
            "suspiciousPhrases": [
                str(x).strip() for x in (parsed.get("suspiciousPhrases") or []) if str(x).strip()
            ][:15],
            "riskIndicators": [
                {
                    "indicator": str(r.get("indicator") or "").strip(),
                    "severity": (
                        str(r.get("severity") or "low").lower()
                        if str(r.get("severity") or "low").lower() in {"low", "medium", "high"}
                        else "low"
                    ),
                    "rationale": str(r.get("rationale") or "").strip(),
                }
                for r in (parsed.get("riskIndicators") or [])
                if isinstance(r, dict) and str(r.get("indicator") or "").strip()
            ][:10],
            "importantTokens": [
                {
                    "token": str(t.get("token") or "").strip(),
                    "weight": max(-1.0, min(1.0, float(t.get("weight") or 0.0))),
                    "frequency": max(1, int(t.get("frequency") or 1)),
                }
                for t in (parsed.get("importantTokens") or [])
                if isinstance(t, dict) and str(t.get("token") or "").strip()
            ][:12],
            "englishTranslation": translation,
            "factCheckBoundary": str(
                parsed.get("factCheckBoundary")
                or "Instruction-tuned LLM textual plausibility assessment only; not an independent fact-check."
            ).strip(),
            "modelName": used_model,
            "modelVersion": "v1beta",
            "modelTrainedStatus": "instruction_tuned_zero_shot",
            "analyzedAt": datetime.now(timezone.utc).isoformat(),
        }
