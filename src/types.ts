export type Confidence = 'High' | 'Medium' | 'Low';
export type Impact = 'High' | 'Medium' | 'Low';
export type Status = 'Pending' | 'Confirmed' | 'Refuted' | 'Unresolved';

export interface Hypothesis {
  id: string;
  summary: string;
  confidence: Confidence;
  impact: Impact;
  signal: string;
  reasoning: string;
  predictedOutcome: string;
  confirmationCriteria: string;
  refutationCriteria: string;
  dataGaps: string;
  timeframeWeeks: number;
  status?: Status;
}

export interface Learning {
  summary: string;
  status: Status;
  reasoning: string;
}

export interface AnalysisResult {
  id: string;
  createdAt: string;
  dataReceived: string;
  usableSignals: string[];
  missingData: string[];
  hypotheses: Hypothesis[];
}

export interface ExperimentMetrics {
  clicks?: number;
  impressions?: number;
  position?: number;
}

export interface ExperimentRecord {
  id: string;
  analysisId: string;
  hypothesisId: string;
  hypothesisKey: string;
  summary: string;
  status: Status;
  actionTaken: string;
  proofUrl: string;
  siteUrl: string;
  reviewDate?: string;
  baselineMetrics: ExperimentMetrics;
  outcomeMetrics?: ExperimentMetrics;
  outcomeNotes?: string;
  createdAt: string;
  updatedAt: string;
}
