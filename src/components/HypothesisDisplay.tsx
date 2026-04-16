import { useState, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import { 
  AlertCircle, 
  CheckCircle2, 
  Info, 
  Copy, 
  Check, 
  FileText,
  TrendingUp, 
  Zap, 
  Target, 
  XCircle,
  HelpCircle,
  Clock,
  Timer
} from 'lucide-react';
import { AnalysisResult, ExperimentRecord, Hypothesis, Status } from '../types';
import { getExperimentsForAnalysis, takeHypothesis } from '../lib/experiments';

interface HypothesisDisplayProps {
  result: AnalysisResult;
  onUpdateStatus: (analysisId: string, id: string, status: Status) => void | Promise<void>;
}

function DecayBar({ createdAt, timeframeWeeks, status }: { createdAt: string, timeframeWeeks: number, status: Status }) {
  const [decay, setDecay] = useState(0);

  useEffect(() => {
    const calculateDecay = () => {
      if (status !== 'Pending') {
        setDecay(100);
        return;
      }
      const start = new Date(createdAt).getTime();
      const now = Date.now();
      const duration = timeframeWeeks * 7 * 24 * 60 * 60 * 1000;
      const progress = Math.min(100, Math.max(0, ((now - start) / duration) * 100));
      setDecay(progress);
    };

    calculateDecay();
    const interval = setInterval(calculateDecay, 60000); // Update every minute
    return () => clearInterval(interval);
  }, [createdAt, timeframeWeeks, status]);

  if (status !== 'Pending' && status !== 'Unresolved') return null;

  const getColor = (d: number) => {
    if (status === 'Unresolved') return 'bg-red-900';
    if (d < 40) return 'bg-green-500';
    if (d < 70) return 'bg-amber-500';
    return 'bg-red-500';
  };

  return (
    <div className="mt-6 pt-6 border-t border-line/10">
      <div className="flex justify-between items-center mb-2">
        <div className="flex items-center gap-2 opacity-40">
          <Clock className="w-3 h-3" />
          <span className="text-[9px] uppercase font-bold tracking-widest">Hypothesis Decay</span>
        </div>
        <span className={`text-[9px] font-mono font-bold ${decay > 70 ? 'text-red-500' : 'opacity-40'}`}>
          {status === 'Unresolved' ? 'EXPIRED' : `${Math.round(decay)}%`}
        </span>
      </div>
      <div className="h-1 bg-ink/5 overflow-hidden">
        <motion.div 
          initial={{ width: 0 }}
          animate={{ width: `${decay}%` }}
          className={`h-full ${getColor(decay)} transition-colors duration-500`}
        />
      </div>
      {status === 'Pending' && (
        <p className="text-[8px] opacity-30 mt-1.5 uppercase tracking-tighter">
          Confirmation Window: {timeframeWeeks} Weeks
        </p>
      )}
    </div>
  );
}

export default function HypothesisDisplay({ result, onUpdateStatus }: HypothesisDisplayProps) {
  const [copied, setCopied] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [experiments, setExperiments] = useState<Record<string, ExperimentRecord>>({});
  const [experimentError, setExperimentError] = useState<string | null>(null);

  const handleCopy = () => {
    navigator.clipboard.writeText(JSON.stringify(result, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toMarkdown = (r: AnalysisResult) => {
    const lines: string[] = [];
    lines.push(`# Mythos SEO Engine — Analysis`);
    lines.push(``);
    lines.push(`**Created:** ${new Date(r.createdAt).toLocaleString()}`);
    lines.push(``);
    lines.push(`## Data received`);
    lines.push(r.dataReceived || '(none)');
    lines.push(``);
    lines.push(`## Usable signals`);
    lines.push(...(r.usableSignals?.length ? r.usableSignals.map(s => `- ${s}`) : ['- (none)']));
    lines.push(``);
    lines.push(`## Missing data`);
    lines.push(...(r.missingData?.length ? r.missingData.map(g => `- ${g}`) : ['- (none)']));
    lines.push(``);
    lines.push(`## Ranked hypotheses`);
    for (const h of r.hypotheses ?? []) {
      lines.push(`### ${h.id}: ${h.summary}`);
      lines.push(`- **Confidence:** ${h.confidence}`);
      lines.push(`- **Impact:** ${h.impact}`);
      lines.push(`- **Status:** ${h.status ?? 'Pending'}`);
      lines.push(`- **Timeframe:** ${h.timeframeWeeks} weeks`);
      lines.push(``);
      lines.push(`**Signal**`);
      lines.push(h.signal || '(none)');
      lines.push(``);
      lines.push(`**Reasoning**`);
      lines.push(h.reasoning || '(none)');
      lines.push(``);
      lines.push(`**Predicted outcome**`);
      lines.push(h.predictedOutcome || '(none)');
      lines.push(``);
      lines.push(`**Confirmation criteria**`);
      lines.push(h.confirmationCriteria || '(none)');
      lines.push(``);
      lines.push(`**Refutation criteria**`);
      lines.push(h.refutationCriteria || '(none)');
      lines.push(``);
      if (h.dataGaps) {
        lines.push(`**Data gaps**`);
        lines.push(h.dataGaps);
        lines.push(``);
      }
    }
    return lines.join('\n');
  };

  const handleCopyMarkdown = () => {
    navigator.clipboard.writeText(toMarkdown(result));
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
  };

  useEffect(() => {
    const loadExperiments = async () => {
      try {
        setExperimentError(null);
        const docs = await getExperimentsForAnalysis(result.id);
        const byKey: Record<string, ExperimentRecord> = {};
        for (const doc of docs) byKey[doc.hypothesisKey] = doc;
        setExperiments(byKey);
      } catch (err) {
        setExperimentError(err instanceof Error ? err.message : 'Failed to load experiments');
      }
    };
    loadExperiments();
  }, [result.id]);

  const handleTake = async (
    hyp: Hypothesis,
    payload: { siteUrl: string; actionTaken: string; proofUrl: string; reviewDate?: string; baselineClicks?: number; baselineImpressions: number; baselinePosition: number; }
  ) => {
    const saved = await takeHypothesis({
      analysisId: result.id,
      hypothesisId: hyp.id,
      summary: hyp.summary,
      siteUrl: payload.siteUrl,
      actionTaken: payload.actionTaken,
      proofUrl: payload.proofUrl,
      reviewDate: payload.reviewDate,
      baselineMetrics: {
        clicks: payload.baselineClicks,
        impressions: payload.baselineImpressions,
        position: payload.baselinePosition,
      },
    });
    setExperiments(prev => ({ ...prev, [saved.hypothesisKey]: saved }));
  };

  return (
    <motion.section 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-8"
    >
      <div className="flex items-center justify-between mb-12">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Info className="w-5 h-5" />
            <h2 className="text-xl font-bold uppercase tracking-tight">Analysis Output</h2>
          </div>
          <span className="col-header">Reasoning Layer: Operational</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleCopyMarkdown}
            className="flex items-center gap-2 px-4 py-2 text-xs uppercase font-bold border border-line hover:bg-ink hover:text-bg transition-colors"
          >
            {copiedMd ? <Check className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
            {copiedMd ? 'Copied Markdown' : 'Copy Markdown'}
          </button>
          <button
            onClick={handleCopy}
            className="flex items-center gap-2 px-4 py-2 text-xs uppercase font-bold border border-line hover:bg-ink hover:text-bg transition-colors"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied JSON' : 'Copy Raw JSON'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-16">
        <div className="p-6 border border-line bg-ink/5">
          <h3 className="text-xs font-bold uppercase tracking-widest mb-4 opacity-50">Data Received</h3>
          <p className="text-sm leading-relaxed">{result.dataReceived}</p>
        </div>
        <div className="p-6 border border-line bg-ink/5">
          <h3 className="text-xs font-bold uppercase tracking-widest mb-4 opacity-50">Usable Signals</h3>
          <ul className="space-y-2">
            {result.usableSignals.map((signal, i) => (
              <li key={i} className="text-xs flex items-start gap-2">
                <span className="mt-1.5 w-1 h-1 bg-ink shrink-0" />
                {signal}
              </li>
            ))}
          </ul>
        </div>
        <div className="p-6 border border-line bg-ink/5">
          <h3 className="text-xs font-bold uppercase tracking-widest mb-4 opacity-50">Data Gaps</h3>
          <ul className="space-y-2">
            {result.missingData.map((gap, i) => (
              <li key={i} className="text-xs flex items-start gap-2 opacity-60">
                <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
                {gap}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="space-y-12">
        <h3 className="text-2xl font-bold uppercase tracking-tighter border-b-2 border-line pb-4">
          Ranked Hypotheses
        </h3>
        
        {result.hypotheses.map((hyp, index) => (
          <div key={`${result.id}-${hyp.id}-${index}`}>
          <HypothesisCard 
            hyp={hyp} 
            index={index} 
            createdAt={result.createdAt}
            analysisId={result.id}
            experiment={experiments[`${result.id}:${hyp.id}`]}
            onTake={handleTake}
            onUpdateStatus={onUpdateStatus}
          />
          </div>
        ))}
      </div>
      {experimentError && <p className="text-xs text-red-700 mt-6">{experimentError}</p>}

      <div className="mt-24 p-8 border border-line bg-ink/5 flex items-start gap-6">
        <AlertCircle className="w-8 h-8 shrink-0 mt-1" />
        <div>
          <h4 className="font-bold uppercase text-sm mb-3 tracking-widest">Verification Protocol</h4>
          <p className="text-sm opacity-70 leading-relaxed max-w-3xl">
            These hypotheses are probabilistic arguments based on the provided data signals. 
            Reasoning and verification are separate. Confirmation requires the specific metric 
            movements defined in the criteria above. Do not take action without a measurement plan.
          </p>
        </div>
      </div>
    </motion.section>
  );
}

function HypothesisCard({ 
  hyp, 
  index, 
  createdAt,
  analysisId,
  experiment,
  onTake,
  onUpdateStatus 
}: { 
  hyp: Hypothesis; 
  index: number; 
  createdAt: string;
  analysisId: string;
  experiment?: ExperimentRecord;
  onTake: (hyp: Hypothesis, payload: { siteUrl: string; actionTaken: string; proofUrl: string; reviewDate?: string; baselineClicks?: number; baselineImpressions: number; baselinePosition: number; }) => Promise<void>;
  onUpdateStatus: (analysisId: string, id: string, status: Status) => void | Promise<void>;
}) {
  const [showTakeForm, setShowTakeForm] = useState(false);
  const [siteUrl, setSiteUrl] = useState(experiment?.siteUrl || '');
  const [actionTaken, setActionTaken] = useState(experiment?.actionTaken || '');
  const [proofUrl, setProofUrl] = useState(experiment?.proofUrl || '');
  const [reviewDate, setReviewDate] = useState(experiment?.reviewDate || '');
  const [baselineClicks, setBaselineClicks] = useState(experiment?.baselineMetrics?.clicks?.toString() || '');
  const [baselineImpressions, setBaselineImpressions] = useState(experiment?.baselineMetrics?.impressions?.toString() || '');
  const [baselinePosition, setBaselinePosition] = useState(experiment?.baselineMetrics?.position?.toString() || '');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const hasTrackedExecution = useMemo(
    () => Boolean(experiment?.proofUrl && typeof experiment?.baselineMetrics?.impressions === 'number' && typeof experiment?.baselineMetrics?.position === 'number'),
    [experiment]
  );

  const handleSave = async () => {
    setSaveError(null);
    const impressions = Number(baselineImpressions);
    const position = Number(baselinePosition);
    const clicksNum = baselineClicks.trim() ? Number(baselineClicks) : undefined;
    if (!actionTaken.trim() || actionTaken.trim().length < 10) return setSaveError('Action taken needs at least 10 characters.');
    if (!/^https?:\/\//.test(proofUrl.trim())) return setSaveError('Proof URL must start with http:// or https://');
    if (!Number.isFinite(impressions) || !Number.isFinite(position)) return setSaveError('Baseline impressions and position are required numbers.');
    if (baselineClicks.trim() && !Number.isFinite(clicksNum)) return setSaveError('Baseline clicks must be numeric if provided.');

    setIsSaving(true);
    try {
      await onTake(hyp, {
        siteUrl: siteUrl.trim(),
        actionTaken: actionTaken.trim(),
        proofUrl: proofUrl.trim(),
        reviewDate: reviewDate || undefined,
        baselineClicks: clicksNum,
        baselineImpressions: impressions,
        baselinePosition: position,
      });
      setShowTakeForm(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleStatusClick = async (status: Status) => {
    if ((status === 'Confirmed' || status === 'Refuted') && !hasTrackedExecution) {
      setSaveError('Take this hypothesis first with proof URL and baseline metrics.');
      setShowTakeForm(true);
      return;
    }
    setSaveError(null);
    await onUpdateStatus(analysisId, hyp.id, status);
  };

  return (
    <motion.div 
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.1 }}
      className={`border border-line p-8 relative transition-all duration-300 ${
        hyp.status === 'Confirmed' ? 'bg-green-50/30 border-green-900/30' : 
        hyp.status === 'Refuted' ? 'bg-red-50/30 border-red-900/30 opacity-60' : 
        hyp.status === 'Unresolved' ? 'bg-red-100/50 border-red-900/50 grayscale opacity-70' :
        'bg-transparent'
      }`}
    >
      <div className="flex flex-col md:flex-row justify-between items-start gap-6 mb-8">
        <div className="flex-grow">
          <div className="flex items-center gap-3 mb-2">
            <span className="font-mono text-xs opacity-40">[{hyp.id}]</span>
            <h4 className="text-xl font-bold uppercase tracking-tight">{hyp.summary}</h4>
          </div>
          <div className="flex gap-4">
            <Badge label="Confidence" value={hyp.confidence} />
            <Badge label="Impact" value={hyp.impact} />
          </div>
        </div>

        <div className="flex gap-2 shrink-0">
          <StatusButton 
            active={hyp.status === 'Pending' || !hyp.status} 
            onClick={() => handleStatusClick('Pending')}
            icon={<HelpCircle className="w-4 h-4" />}
            label="Pending"
            color="gray"
          />
          <StatusButton 
            active={hyp.status === 'Confirmed'} 
            onClick={() => handleStatusClick('Confirmed')}
            icon={<CheckCircle2 className="w-4 h-4" />}
            label="Confirm"
            color="green"
          />
          <StatusButton 
            active={hyp.status === 'Refuted'} 
            onClick={() => handleStatusClick('Refuted')}
            icon={<XCircle className="w-4 h-4" />}
            label="Refute"
            color="red"
          />
          <StatusButton 
            active={hyp.status === 'Unresolved'} 
            onClick={() => handleStatusClick('Unresolved')}
            icon={<Timer className="w-4 h-4" />}
            label="Unresolved"
            color="red"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
        <div className="space-y-6">
          <DetailSection icon={<TrendingUp className="w-4 h-4" />} title="Signal" content={hyp.signal} />
          <DetailSection icon={<Zap className="w-4 h-4" />} title="Reasoning" content={hyp.reasoning} />
        </div>
        <div className="space-y-6">
          <DetailSection icon={<Target className="w-4 h-4" />} title="Predicted Outcome" content={hyp.predictedOutcome} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <DetailSection title="Confirmation" content={hyp.confirmationCriteria} small />
            <DetailSection title="Refutation" content={hyp.refutationCriteria} small />
          </div>
        </div>
      </div>
      
      {hyp.dataGaps && (
        <div className="mt-8 pt-6 border-t border-line/10">
          <span className="text-[10px] font-bold uppercase tracking-widest opacity-40 block mb-2">Data Gaps</span>
          <p className="text-xs italic opacity-60">{hyp.dataGaps}</p>
        </div>
      )}

      <div className="mt-8 pt-6 border-t border-line/10">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[10px] font-bold uppercase tracking-widest opacity-50">Execution Tracking</span>
          <button
            onClick={() => setShowTakeForm(v => !v)}
            className="text-[10px] uppercase font-bold border border-line px-3 py-1.5 hover:bg-ink hover:text-bg transition-colors"
          >
            {experiment ? 'Update Execution' : 'Take Hypothesis'}
          </button>
        </div>
        {experiment && (
          <div className="mt-3 text-xs opacity-70 space-y-1">
            <p><strong>Status:</strong> {experiment.status}</p>
            <p><strong>Proof:</strong> <a className="underline" href={experiment.proofUrl} target="_blank" rel="noreferrer">{experiment.proofUrl}</a></p>
            <p><strong>Baseline:</strong> clicks {experiment.baselineMetrics.clicks ?? 'n/a'} | impressions {experiment.baselineMetrics.impressions ?? 'n/a'} | position {experiment.baselineMetrics.position ?? 'n/a'}</p>
          </div>
        )}
        {showTakeForm && (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <input value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="Site URL (optional)" className="border border-line p-2 bg-transparent" />
            <input value={proofUrl} onChange={(e) => setProofUrl(e.target.value)} placeholder="Proof URL (https://...)" className="border border-line p-2 bg-transparent" />
            <input value={baselineClicks} onChange={(e) => setBaselineClicks(e.target.value)} placeholder="Baseline clicks (optional)" className="border border-line p-2 bg-transparent" />
            <input value={baselineImpressions} onChange={(e) => setBaselineImpressions(e.target.value)} placeholder="Baseline impressions" className="border border-line p-2 bg-transparent" />
            <input value={baselinePosition} onChange={(e) => setBaselinePosition(e.target.value)} placeholder="Baseline position" className="border border-line p-2 bg-transparent" />
            <input type="date" value={reviewDate ? reviewDate.slice(0, 10) : ''} onChange={(e) => setReviewDate(e.target.value)} className="border border-line p-2 bg-transparent" />
            <textarea value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} placeholder="What did you ship for this hypothesis?" className="md:col-span-2 border border-line p-2 bg-transparent min-h-20" />
            <div className="md:col-span-2 flex items-center gap-3">
              <button onClick={handleSave} disabled={isSaving} className="text-[10px] uppercase font-bold border border-line px-3 py-2 hover:bg-ink hover:text-bg transition-colors disabled:opacity-40">
                {isSaving ? 'Saving...' : 'Save Execution'}
              </button>
              {saveError && <span className="text-red-700">{saveError}</span>}
            </div>
          </div>
        )}
      </div>

      <DecayBar createdAt={createdAt} timeframeWeeks={hyp.timeframeWeeks} status={hyp.status || 'Pending'} />
    </motion.div>
  );
}

function Badge({ label, value }: { label: string; value: string }) {
  const colors = {
    High: 'bg-ink text-bg',
    Medium: 'border border-line text-ink',
    Low: 'opacity-40 border border-line text-ink'
  };
  
  return (
    <div className="flex items-center gap-2">
      <span className="text-[9px] uppercase font-bold tracking-widest opacity-40">{label}:</span>
      <span className={`text-[10px] px-2 py-0.5 uppercase font-bold ${colors[value as keyof typeof colors]}`}>
        {value}
      </span>
    </div>
  );
}

function DetailSection({ icon, title, content, small }: { icon?: React.ReactNode; title: string; content: string; small?: boolean }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 opacity-40">
        {icon}
        <h5 className={`font-bold uppercase tracking-widest ${small ? 'text-[9px]' : 'text-[10px]'}`}>{title}</h5>
      </div>
      <p className={`${small ? 'text-xs' : 'text-sm'} leading-relaxed`}>{content}</p>
    </div>
  );
}

function StatusButton({ active, onClick, icon, label, color }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; color: 'green' | 'red' | 'gray' }) {
  const activeStyles = {
    green: 'bg-green-900 text-white border-green-900',
    red: 'bg-red-900 text-white border-red-900',
    gray: 'bg-ink text-bg border-ink'
  };

  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 px-3 py-1.5 border text-[10px] uppercase font-bold transition-all ${
        active ? activeStyles[color] : 'border-line opacity-40 hover:opacity-100'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
