import { AnalysisResult, Learning } from "../types";

export async function generateHypotheses(rawData: string, learnings: Learning[] = []): Promise<AnalysisResult> {
  const response = await fetch('/api/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ data: rawData, learnings }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to generate hypotheses');
  }

  return response.json();
}
