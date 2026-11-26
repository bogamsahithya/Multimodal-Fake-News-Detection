# Multimodal Fake News Detection and Misinformation Pattern Analysis System

An AI-powered platform designed to analyze news content across multiple formats and provide evidence-based insights to help identify potential misinformation.

## About the Project

The **Multimodal Fake News Detection and Misinformation Pattern Analysis System** analyzes information from different sources, including text, news URLs, images, videos, and screen recordings.

The system uses AI-based analysis to examine submitted content, identify potentially misleading information, and generate an assessment with supporting explanations.

It aims to make misinformation analysis more accessible through a unified dashboard.

## Key Features

- **Text Analysis:** Analyze news text and generate an AI-based assessment.
- **URL Analysis:** Extract and analyze available content from news URLs.
- **Image Analysis:** Examine uploaded images for potentially misleading content.
- **Video Analysis:** Analyze video content and available visual or audio information.
- **Screen Recording Analysis:** Examine frames and available transcript information from screen recordings.
- **Multilingual Analysis:** Support analysis across multiple languages.
- **Pattern Analysis:** Explore misinformation patterns and statistical insights.
- **Reports:** View and organize analysis results.

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Express |
| AI Integration | Google Gemini API |
| Additional Backend | Python, FastAPI |
| Database / Services | Firebase |
| Styling | CSS |

## System Workflow

1. User submits text, a URL, an image, a video, or a screen recording.
2. The application extracts available content.
3. AI-based processing examines the extracted information.
4. The system generates an assessment and supporting explanation.
5. Results are displayed through the dashboard.

## Project Structure

```text
Multimodal-Fake-News-Detection/
│
├── backend/
│   ├── main.py
│   ├── model_interface.py
│   ├── preprocessing.py
│   └── requirements.txt
│
├── server/
│   ├── geminiClient.ts
│   ├── firestoreRest.ts
│   ├── textPreprocessing.ts
│   └── urlFetcher.ts
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── services/
│   ├── types/
│   └── utils/
│
├── server.ts
├── package.json
├── vite.config.ts
├── .env.example
└── README.md
```

## Installation and Setup

### Prerequisites

- Node.js
- npm
- Google Gemini API key
- Visual Studio Code (recommended)

### 1. Clone the repository

```bash
git clone https://github.com/bogamsahithya/Multimodal-Fake-News-Detection.git
```

### 2. Open the project folder

```bash
cd Multimodal-Fake-News-Detection
```

### 3. Install dependencies

```bash
npm install --legacy-peer-deps
```

### 4. Configure environment variables

Create a `.env` file in the project root and add:

```env
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
APP_URL=http://localhost:3000
VITE_FASTAPI_BASE_URL=
```

Replace `YOUR_GEMINI_API_KEY` with your own API key.

**Important:** Never upload your actual `.env` file or API key to GitHub.

### 5. Start the application

```bash
npm run dev
```

### 6. Open in your browser

```text
http://localhost:3000
```

## Analysis Results

The system may provide assessments such as:

- **FAKE:** Evidence indicates potentially fabricated or misleading information.
- **GENUINE:** Available evidence supports the submitted information.
- **SUSPICIOUS:** Content contains signals that require further verification.
- **INSUFFICIENT EVIDENCE:** Available information is not enough to make a reliable assessment.

AI-generated assessments are decision-support outputs, not guaranteed fact-checking conclusions. Results depend on the quality and availability of the submitted content and supporting evidence.

## Project Objectives

- Develop a unified platform for multimodal misinformation analysis.
- Apply AI to examine different types of digital content.
- Provide understandable explanations alongside assessment results.
- Explore misinformation patterns through statistical analysis.
- Promote responsible digital information consumption.

## Future Enhancements

- Improved multilingual content extraction.
- More reliable audio transcription and video analysis.
- Integration with trusted fact-checking sources.
- Enhanced evidence verification.
- Improved real-time misinformation monitoring.

## Author

**B. Sahithya**

GitHub: [@bogamsahithya](https://github.com/bogamsahithya)

## Repository

[Multimodal Fake News Detection and Misinformation Pattern Analysis System](https://github.com/bogamsahithya/Multimodal-Fake-News-Detection)

---

*Developed as an AI-based project focused on identifying and analyzing digital misinformation.*
