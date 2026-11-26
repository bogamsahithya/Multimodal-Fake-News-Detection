"""Unicode-aware multilingual text preprocessing and script detection for 11 languages."""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple


SUPPORTED_LANGUAGES: Tuple[str, ...] = (
    "English",
    "Telugu",
    "Hindi",
    "Tamil",
    "Kannada",
    "Malayalam",
    "Marathi",
    "Bengali",
    "Gujarati",
    "Punjabi",
    "Urdu",
)

LANGUAGE_REGISTRY: Dict[str, Dict[str, object]] = {
    "English": {"native": "English", "iso": "en", "script": "Latin", "rtl": False},
    "Telugu": {"native": "తెలుగు", "iso": "te", "script": "Telugu", "rtl": False},
    "Hindi": {"native": "हिन्दी", "iso": "hi", "script": "Devanagari", "rtl": False},
    "Tamil": {"native": "தமிழ்", "iso": "ta", "script": "Tamil", "rtl": False},
    "Kannada": {"native": "ಕನ್ನಡ", "iso": "kn", "script": "Kannada", "rtl": False},
    "Malayalam": {"native": "മലയാളം", "iso": "ml", "script": "Malayalam", "rtl": False},
    "Marathi": {"native": "मराठी", "iso": "mr", "script": "Devanagari", "rtl": False},
    "Bengali": {"native": "বাংলা", "iso": "bn", "script": "Bengali", "rtl": False},
    "Gujarati": {"native": "ગુજરાતી", "iso": "gu", "script": "Gujarati", "rtl": False},
    "Punjabi": {"native": "ਪੰਜਾਬੀ", "iso": "pa", "script": "Gurmukhi", "rtl": False},
    "Urdu": {"native": "اردو", "iso": "ur", "script": "Perso-Arabic", "rtl": True},
}

MARATHI_MARKERS = {
    "आहे", "आहेत", "नाही", "आणि", "यांनी", "मधील", "साठी", "केले", "असल्याचे",
    "होते", "मात्र", "येथे", "करण्यात", "झाले", "असून", "त्यांनी", "पुणे", "मुंबई",
    "माहिती", "योजना", "शासन", "महाराष्ट्र", "तपास", "अहवाल",
}

HINDI_MARKERS = {
    "है", "हैं", "और", "नहीं", "को", "के", "की", "का", "में", "लिए", "गया",
    "गई", "बताया", "गए", "से", "पर", "अनुसार", "द्वारा", "जारी", "भारत",
    "सरकार", "दावा", "भ्रामक", "सूचना",
}

MULTILINGUAL_STOPWORDS = {
    "the", "is", "in", "at", "of", "on", "and", "a", "an", "to", "for", "with",
    "by", "from", "that", "this", "it", "as", "are", "was", "were", "be", "been",
    "or", "not", "but", "if", "into", "over", "after", "about", "has", "have",
    "है", "हैं", "और", "के", "की", "का", "में", "को", "से", "पर", "लिए", "यह", "वह", "एक",
    "आहे", "आहेत", "आणि", "या", "ते", "हे", "मध्ये", "साठी", "वर",
    "మరియు", "ఈ", "ఆ", "ఒక", "లో", "కు", "పై", "నుండి", "కోసం",
    "மற்றும்", "இந்த", "அந்த", "ஒரு", "உள்ளது", "என்று", "ஆகும்",
    "ಮತ್ತು", "ಈ", "ಆ", "ಒಂದು", "ಇದೆ", "ಎಂದು", "ಗಾಗಿ",
    "ഒരു", "ഈ", "ആ", "എന്ന്", "ആണ്", "ഉം",
    "এবং", "এই", "একটি", "করা", "হয়েছে", "থেকে", "জন্য",
    "અને", "આ", "એક", "છે", "માટે", "પર", "થી",
    "ਅਤੇ", "ਇਹ", "ਉਹ", "ਇੱਕ", "ਹੈ", "ਵਿੱਚ", "ਲਈ",
    "اور", "یہ", "وہ", "ایک", "ہے", "ہیں", "میں", "کو", "کے", "کی", "کا", "سے",
}

SCRIPT_PATTERNS = [
    ("Telugu", re.compile(r"[\u0C00-\u0C7F]")),
    ("Tamil", re.compile(r"[\u0B80-\u0BFF]")),
    ("Kannada", re.compile(r"[\u0C80-\u0CFF]")),
    ("Malayalam", re.compile(r"[\u0D00-\u0D7F]")),
    ("Bengali", re.compile(r"[\u0980-\u09FF]")),
    ("Gujarati", re.compile(r"[\u0A80-\u0AFF]")),
    ("Punjabi", re.compile(r"[\u0A00-\u0A7F]")),
    ("Urdu", re.compile(r"[\u0600-\u06FF\u0750-\u077F]")),
]

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
LATIN_RE = re.compile(r"[A-Za-z]")
INVISIBLE_RE = re.compile(r"[\u200B\u200E\u200F\uFEFF]")
SENTENCE_SPLIT_RE = re.compile(r"[.!?।\u06D4\u061F]+")
PUNCT_COUNT_RE = re.compile(r"[!?.,;:।\u06D4\u061F]")


def resolve_supported_language(value: Optional[str]) -> str:
    if not value:
        return "Auto"
    cleaned = value.strip().lower()
    if not cleaned or cleaned == "auto":
        return "Auto"
    for lang in SUPPORTED_LANGUAGES:
        meta = LANGUAGE_REGISTRY[lang]
        if lang.lower() == cleaned or str(meta["iso"]).lower() == cleaned:
            return lang
    return "Auto"


@dataclass
class LanguageDetection:
    language: str
    script: str
    iso_code: str
    confidence: float
    rtl: bool
    method: str


def detect_language_and_script(text: str) -> LanguageDetection:
    trimmed = text.strip()
    if not trimmed:
        return LanguageDetection(
            language="English",
            script="Latin",
            iso_code="en",
            confidence=0.0,
            rtl=False,
            method="default_fallback",
        )

    counts = [(lang, len(pat.findall(trimmed))) for lang, pat in SCRIPT_PATTERNS]
    devanagari_count = len(DEVANAGARI_RE.findall(trimmed))
    latin_count = len(LATIN_RE.findall(trimmed))
    total_chars = sum(c for _, c in counts) + devanagari_count + latin_count

    top_lang, top_count = max(counts, key=lambda pair: pair[1])

    if devanagari_count > 0 and devanagari_count >= top_count and devanagari_count >= latin_count * 0.4:
        tokens = trimmed.split()
        marathi_score = 0
        hindi_score = 0
        for raw in tokens:
            clean = raw.strip("।,!?;:\"'()")
            if clean in MARATHI_MARKERS:
                marathi_score += 1
            if clean in HINDI_MARKERS:
                hindi_score += 1
        if "ळ" in trimmed:
            marathi_score += 2
        detected = "Marathi" if marathi_score > hindi_score else "Hindi"
        meta = LANGUAGE_REGISTRY[detected]
        ratio = (devanagari_count / total_chars * 100.0) if total_chars > 0 else 85.0
        return LanguageDetection(
            language=detected,
            script=str(meta["script"]),
            iso_code=str(meta["iso"]),
            confidence=round(min(99.5, max(72.0, ratio)), 1),
            rtl=False,
            method="lexical_disambiguation",
        )

    if top_count > 0 and top_count >= latin_count * 0.35:
        meta = LANGUAGE_REGISTRY[top_lang]
        ratio = (top_count / total_chars * 100.0) if total_chars > 0 else 90.0
        return LanguageDetection(
            language=top_lang,
            script=str(meta["script"]),
            iso_code=str(meta["iso"]),
            confidence=round(min(99.8, max(78.0, ratio)), 1),
            rtl=bool(meta["rtl"]),
            method="unicode_script",
        )

    ratio = (latin_count / total_chars * 100.0) if total_chars > 0 else 90.0
    return LanguageDetection(
        language="English",
        script="Latin",
        iso_code="en",
        confidence=round(min(99.5, max(70.0, ratio)), 1),
        rtl=False,
        method="unicode_script" if latin_count > 0 else "default_fallback",
    )


def _strip_edge_punctuation(token: str) -> str:
    # Preserve Unicode letters, combining marks (Indic matras/halant), and numbers inside tokens.
    start = 0
    end = len(token)
    while start < end and unicodedata.category(token[start])[0] not in ("L", "M", "N"):
        start += 1
    while end > start and unicodedata.category(token[end - 1])[0] not in ("L", "M", "N"):
        end -= 1
    return token[start:end]


def preprocess_unicode_text(raw_text: str, requested_language: Optional[str] = None) -> Dict[str, object]:
    original_text = raw_text.strip()
    normalized = unicodedata.normalize("NFC", original_text)
    normalized = INVISIBLE_RE.sub("", normalized)
    normalized = re.sub(r"[ \t\r]+", " ", normalized)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized).strip()

    detected = detect_language_and_script(normalized)
    resolved = resolve_supported_language(requested_language)
    effective_language = detected.language if resolved == "Auto" else resolved
    meta = LANGUAGE_REGISTRY[effective_language]

    raw_tokens = normalized.split() if normalized else []
    sentences = [s for s in SENTENCE_SPLIT_RE.split(normalized) if s.strip()] if normalized else []
    exclamation_count = normalized.count("!")
    uppercase_chars = sum(1 for ch in normalized if "A" <= ch <= "Z")
    alpha_chars = len(LATIN_RE.findall(normalized))
    uppercase_ratio = (uppercase_chars / alpha_chars * 100.0) if alpha_chars > 0 else 0.0

    cleaned_tokens: List[str] = []
    stopwords_removed = 0
    for tok in raw_tokens:
        cleaned = _strip_edge_punctuation(tok.lower())
        if not cleaned:
            continue
        if cleaned in MULTILINGUAL_STOPWORDS:
            stopwords_removed += 1
            continue
        cleaned_tokens.append(cleaned)

    unique_tokens = set(cleaned_tokens)
    lexical_diversity = (len(unique_tokens) / len(cleaned_tokens) * 100.0) if cleaned_tokens else 0.0
    punct_matches = len(PUNCT_COUNT_RE.findall(original_text))
    punctuation_density = round((punct_matches / len(original_text) * 100.0), 2) if original_text else 0.0

    return {
        "originalText": original_text,
        "normalizedText": normalized,
        "detectedLanguage": effective_language,
        "detectedScript": str(meta["script"]),
        "isoCode": str(meta["iso"]),
        "rtl": bool(meta["rtl"]),
        "detectionConfidence": detected.confidence,
        "detectionMethod": detected.method,
        "punctuationDensity": punctuation_density,
        "summary": {
            "rawCharacterCount": len(original_text),
            "normalizedCharacterCount": len(normalized),
            "rawWordCount": len(raw_tokens),
            "cleanedWordCount": len(cleaned_tokens),
            "sentenceCount": max(1, len(sentences)),
            "stopwordsRemoved": stopwords_removed,
            "lexicalDiversity": round(lexical_diversity, 1),
            "exclamationCount": exclamation_count,
            "uppercaseRatio": round(uppercase_ratio, 1),
            "normalizedTokens": cleaned_tokens[:60],
            "normalizedText": normalized[:4000],
            "preprocessingStatus": f"Unicode NFC Normalized ({meta['script']})",
        },
    }


def deterministic_record_id(prefix: str, fingerprint: str) -> str:
    digest = hashlib.sha256(fingerprint.encode("utf-8")).hexdigest()[:14].upper()
    return f"{prefix}-{digest}"
