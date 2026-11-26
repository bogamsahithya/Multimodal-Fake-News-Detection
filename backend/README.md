# Python FastAPI Multilingual Backend

This folder implements the optional external Python FastAPI backend (`backend/main.py`) with:

- `GET /health`
- `POST /api/v1/analyze/text`
- `POST /api/v1/analyze/url`
- `POST /api/v1/translate`

## Honest Model Provenance

- **No trained IndicBERT or XLM-RoBERTa fake-news classification weights** exist in this repository (`LocalTransformerAdapter` in `backend/model_interface.py` verifies `HF_FAKE_NEWS_MODEL_PATH` and refuses to emit fake predictions when weights are absent).
- Active inference uses `GeminiClassifierAdapter` (`gemini-4-hydrogen` primary, `gemini-3.1-flash-lite` fallback via server-side `GEMINI_API_KEY`) as an **instruction-tuned LLM performing zero-shot textual plausibility and claim analysis**.

## Run Locally

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
export GEMINI_API_KEY="your-key"
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

In the web app's **Backend Config** modal, enter `http://localhost:8000` (or leave blank to use the built-in Node/Express + Gemini `/api` routes on port `3000`).
