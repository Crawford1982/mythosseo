import { ExperimentRecord, ExperimentMetrics, Status } from '../types';

export type TakeHypothesisInput = {
  analysisId: string;
  hypothesisId: string;
  summary: string;
  siteUrl?: string;
  actionTaken: string;
  proofUrl: string;
  reviewDate?: string;
  baselineMetrics: ExperimentMetrics;
};

export async function getExperimentsForAnalysis(analysisId: string): Promise<ExperimentRecord[]> {
  const response = await fetch(`/api/experiments?analysisId=${encodeURIComponent(analysisId)}`);
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to load experiments');
  }
  const data = await response.json();
  return data.experiments || [];
}

export async function takeHypothesis(payload: TakeHypothesisInput): Promise<ExperimentRecord> {
  const response = await fetch('/api/experiments/take', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to save hypothesis execution');
  }
  const data = await response.json();
  return data.experiment;
}

export async function updateExperimentStatus(payload: {
  analysisId: string;
  hypothesisId: string;
  status: Status;
  outcomeMetrics?: ExperimentMetrics;
  outcomeNotes?: string;
}): Promise<ExperimentRecord> {
  const response = await fetch('/api/experiments/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to update experiment status');
  }
  const data = await response.json();
  return data.experiment;
}

