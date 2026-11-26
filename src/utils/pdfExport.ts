import { jsPDF } from 'jspdf';
import {
  AnalysisRecord,
  DescriptiveStatsResult,
  NewsLanguage,
} from '../types/analysis';
import { formatNum } from './statistics';
import { LANGUAGE_REGISTRY } from './languageSupport';

function safePdfText(text: string): string {
  // Standard PDF Helvetica font supports ASCII/Latin-1 cleanly; replace unsupported non-Latin glyphs gracefully when needed
  const hasNonLatin = /[^\u0000-\u00FF]/.test(text);
  if (!hasNonLatin) return text;
  const asciiFallback = text.replace(/[^\u0020-\u007E\n]/g, '').trim();
  return asciiFallback.length > 0
    ? `${asciiFallback} [Original Unicode script preserved in web/JSON export]`
    : '[Non-Latin Unicode Script — View native glyphs in Web UI or UTF-8 JSON export; see English Translation below]';
}

export function downloadIndividualReportPdf(record: AnalysisRecord): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 52;

  doc.setFillColor(11, 22, 44);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('MULTIMODAL FAKE NEWS DETECTION & PATTERN ANALYSIS', 40, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(125, 211, 252);
  doc.text(
    `Individual Report  |  ID: ${record.id}  |  Language: ${record.language} (${LANGUAGE_REGISTRY[record.language].iso639_1.toUpperCase()})`,
    40,
    58
  );

  y = 118;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  const titleLines = doc.splitTextToSize(safePdfText(record.title), pageWidth - 80);
  doc.text(titleLines, 40, y);
  y += titleLines.length * 17 + 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  const meta = [
    `Content Type: ${record.contentType.toUpperCase()}`,
    `Language & Script: ${record.language} (${record.detectedScript || LANGUAGE_REGISTRY[record.language].script})`,
    `Category: ${record.category}`,
    `Source: ${record.source ?? 'Not available / Unattributed'}`,
    ...(record.sourceUrl ? [`Source URL: ${record.sourceUrl}`] : []),
    `Timestamp: ${record.timestamp ?? 'No timestamp recorded'}`,
    `Inference Origin: ${
      record.inferenceOrigin === 'gemini_live'
        ? `Real Gemini AI (${record.aiAnalysis?.aiModel || 'gemini-3.1-flash-lite'})`
        : record.inferenceOrigin === 'fastapi_live'
        ? 'FastAPI Live Model'
        : record.inferenceOrigin === 'client_preprocessed'
        ? 'Client Preprocessed (Not Submitted to External FastAPI ML)'
        : 'Sample Reference Dataset'
    }`,
  ];
  for (const line of meta) {
    const wrapped = doc.splitTextToSize(line, pageWidth - 80);
    doc.text(wrapped, 40, y);
    y += wrapped.length * 14 + 2;
  }

  y += 8;
  doc.setDrawColor(203, 213, 225);
  doc.line(40, y, pageWidth - 40, y);
  y += 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Classification & Quantitative Signals', 40, y);
  y += 18;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const displayVerdict = record.assessmentLabel
    ? `${record.assessmentLabel} (${record.classification})`
    : record.classification;
  doc.text(`Classification: ${displayVerdict}`, 40, y);
  doc.text(
    `Confidence: ${record.confidence !== null ? `${record.confidence.toFixed(1)}%` : 'Not quantified'}`,
    315,
    y
  );
  y += 16;
  doc.text(
    `Sensationalism Index: ${
      record.sensationalismIndex !== null ? `${record.sensationalismIndex.toFixed(1)} / 100` : 'Not quantified'
    }`,
    40,
    y
  );
  doc.text(`Word Count: ${record.wordCount}`, 315, y);
  y += 24;

  if (record.aiAnalysis?.explanation) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('AI Assessment Explanation', 40, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const expLines = doc.splitTextToSize(safePdfText(record.aiAnalysis.explanation), pageWidth - 80);
    doc.text(expLines, 40, y);
    y += expLines.length * 13 + 12;
  }

  if (record.aiAnalysis?.supportingEvidence?.length) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Supporting Evidence', 40, y);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    for (const ev of record.aiAnalysis.supportingEvidence.slice(0, 5)) {
      const evLines = doc.splitTextToSize(`+ ${safePdfText(ev)}`, pageWidth - 88);
      doc.text(evLines, 48, y);
      y += evLines.length * 12 + 4;
    }
    y += 8;
  }

  if (record.aiAnalysis?.riskIndicators?.length) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Suspicious / Risk Indicators', 40, y);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    for (const r of record.aiAnalysis.riskIndicators.slice(0, 5)) {
      const rLines = doc.splitTextToSize(`! [${r.severity.toUpperCase()}] ${safePdfText(r.indicator)}: ${safePdfText(r.rationale)}`, pageWidth - 88);
      doc.text(rLines, 48, y);
      y += rLines.length * 12 + 4;
    }
    y += 8;
  }

  // Original excerpt
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Original Language Text (${record.language})`, 40, y);
  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const origLines = doc.splitTextToSize(safePdfText(record.excerpt), pageWidth - 80);
  doc.text(origLines, 40, y);
  y += origLines.length * 13 + 14;

  // English translation if available
  if (record.englishTranslation && record.language !== 'English') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('English Translation (Optional Reference)', 40, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const transLines = doc.splitTextToSize(record.englishTranslation, pageWidth - 80);
    doc.text(transLines, 40, y);
    y += transLines.length * 13 + 16;
  }

  const boundaryText =
    record.aiAnalysis?.factCheckBoundary || record.evidenceDisclaimer;
  const discLines = doc.splitTextToSize(boundaryText, pageWidth - 100);
  const boxHeight = Math.max(56, discLines.length * 12 + 30);

  doc.setFillColor(241, 245, 249);
  doc.rect(40, y, pageWidth - 80, boxHeight, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Verification Notice & Methodology Boundary', 50, y + 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(51, 65, 85);
  doc.text(discLines, 50, y + 34);

  doc.save(`${record.id}_${record.language.toLowerCase()}_report.pdf`);
}

export function downloadStatisticalSummaryPdf(
  records: AnalysisRecord[],
  confidenceStats: DescriptiveStatsResult,
  sensationalismStats: DescriptiveStatsResult,
  wordCountStats: DescriptiveStatsResult,
  languageLabel: string = 'All 11 Languages'
): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 52;

  doc.setFillColor(11, 22, 44);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('MULTIMODAL MISINFORMATION STATISTICAL SUMMARY REPORT', 40, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(125, 211, 252);
  doc.text(
    `Scope: ${languageLabel}  |  Records: N = ${records.length}  |  Date: ${new Date().toISOString().slice(0, 10)}`,
    40,
    58
  );

  y = 118;
  const classified = records.filter((r) => r.classification !== 'Pending ML Inference');
  const fakeCount = classified.filter((r) => r.classification === 'Fake Pattern').length;
  const genuineCount = classified.filter((r) => r.classification === 'Genuine Pattern').length;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Corpus Composition Overview', 40, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Total Records: ${records.length} (Classified: ${classified.length})`, 40, y);
  y += 16;
  doc.text(
    `Fake Pattern: ${fakeCount} (${((fakeCount / Math.max(1, classified.length)) * 100).toFixed(1)}%)   |   Genuine Pattern: ${genuineCount} (${((genuineCount / Math.max(1, classified.length)) * 100).toFixed(1)}%)`,
    40,
    y
  );
  y += 28;

  const sections = [
    { label: '2. Descriptive Statistics: Model Confidence (%)', stats: confidenceStats },
    { label: '3. Descriptive Statistics: Sensationalism Index (0-100)', stats: sensationalismStats },
    { label: '4. Descriptive Statistics: Document Word Count', stats: wordCountStats },
  ];

  for (const sec of sections) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    doc.text(sec.label, 40, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.8);
    doc.setTextColor(51, 65, 85);
    const s = sec.stats;
    doc.text(
      `Mean: ${formatNum(s.mean)}   |   Median: ${formatNum(s.median)}   |   Mode: ${s.mode.map((m) => formatNum(m, 1)).join(', ')}`,
      48,
      y
    );
    y += 15;
    doc.text(
      `Sample Variance: ${formatNum(s.sampleVariance)}   |   Std Dev: ${formatNum(s.stdDev)}   |   IQR: ${formatNum(s.iqr)}`,
      48,
      y
    );
    y += 15;
    doc.text(
      `Min: ${formatNum(s.min)}   |   Q1: ${formatNum(s.q1)}   |   Q3: ${formatNum(s.q3)}   |   Max: ${formatNum(s.max)}`,
      48,
      y
    );
    y += 26;
  }

  doc.save(`statistical_summary_${languageLabel.toLowerCase().replace(/\s+/g, '_')}.pdf`);
}

export function downloadLanguageSpecificPdf(
  language: NewsLanguage,
  langRecords: AnalysisRecord[],
  confidenceStats: DescriptiveStatsResult
): void {
  const meta = LANGUAGE_REGISTRY[language];
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 52;

  doc.setFillColor(11, 22, 44);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`LANGUAGE-SPECIFIC ANALYSIS REPORT: ${language.toUpperCase()}`, 40, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(125, 211, 252);
  doc.text(
    `Script: ${meta.script}  |  ISO: ${meta.iso639_1}  |  OCR: ${meta.ocrCode}  |  ASR: ${meta.asrCode}  |  N = ${langRecords.length}`,
    40,
    58
  );

  y = 118;
  const classified = langRecords.filter((r) => r.classification !== 'Pending ML Inference');
  const fakeCount = classified.filter((r) => r.classification === 'Fake Pattern').length;
  const genuineCount = classified.filter((r) => r.classification === 'Genuine Pattern').length;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Language Classification & Confidence Summary', 40, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    `Total Records: ${langRecords.length}   |   Fake Pattern: ${fakeCount}   |   Genuine Pattern: ${genuineCount}`,
    40,
    y
  );
  y += 16;
  doc.text(
    `Confidence Mean: ${formatNum(confidenceStats.mean)}%   |   Median: ${formatNum(confidenceStats.median)}%   |   Std Dev: ${formatNum(confidenceStats.stdDev)}%`,
    40,
    y
  );
  y += 28;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('2. Recorded Samples & English Reference Translations', 40, y);
  y += 18;

  for (const r of langRecords.slice(0, 6)) {
    if (y > 720) break;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${r.id}  |  ${r.contentType.toUpperCase()}  |  ${r.classification} (${r.confidence !== null ? `${r.confidence.toFixed(1)}%` : 'Pending'})`,
      40,
      y
    );
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    const bodyText = r.englishTranslation || safePdfText(r.excerpt);
    const lines = doc.splitTextToSize(bodyText, pageWidth - 80);
    doc.text(lines, 48, y);
    y += lines.length * 12 + 12;
  }

  doc.save(`${language.toLowerCase()}_language_analysis_report.pdf`);
}
