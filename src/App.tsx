import { useState, useEffect } from 'react';
import Header from './components/Header';
import DataInput from './components/DataInput';
import HypothesisDisplay from './components/HypothesisDisplay';
import { generateHypotheses } from './lib/gemini';
import { updateExperimentStatus } from './lib/experiments';
import { AlertCircle, Loader2, History, Trash2, ChevronRight } from 'lucide-react';
import { AnalysisResult, Status } from './types';

const STORAGE_KEY = 'mythos_analysis_history';

export default function App() {
  const [history, setHistory] = useState<AnalysisResult[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  // Load history from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setHistory(parsed);
        if (parsed.length > 0) {
          setCurrentIndex(0);
        }
      } catch (e) {
        console.error('Failed to load history', e);
      }
    }
  }, []);

  // Save history to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  }, [history]);

  // Auto-expiry logic
  useEffect(() => {
    const checkExpiry = () => {
      let changed = false;
      const newHistory = history.map(item => {
        const start = new Date(item.createdAt).getTime();
        const now = Date.now();
        
        const newHypotheses = item.hypotheses.map(h => {
          if (h.status === 'Pending' || !h.status) {
            const duration = h.timeframeWeeks * 7 * 24 * 60 * 60 * 1000;
            if (now - start > duration) {
              changed = true;
              return { ...h, status: 'Unresolved' as const };
            }
          }
          return h;
        });

        if (changed) return { ...item, hypotheses: newHypotheses };
        return item;
      });

      if (changed) {
        setHistory(newHistory);
      }
    };

    const interval = setInterval(checkExpiry, 60000); // Check every minute
    checkExpiry(); // Initial check
    return () => clearInterval(interval);
  }, [history]);

  const handleProcess = async (data: string) => {
    setIsLoading(true);
    setError(null);
    try {
      // Gather learnings from history (confirmed/refuted/unresolved hypotheses)
      const allLearnings = history.flatMap(item => 
        item.hypotheses
          .filter(h => h.status === 'Confirmed' || h.status === 'Refuted' || h.status === 'Unresolved')
          .map(h => ({
            summary: h.summary,
            status: h.status,
            reasoning: h.reasoning
          }))
      );

      const confirmed = allLearnings.filter(l => l.status === 'Confirmed').slice(0, 4);
      const refuted = allLearnings.filter(l => l.status === 'Refuted').slice(0, 3);
      const unresolved = allLearnings.filter(l => l.status === 'Unresolved').slice(0, 3);
      const learnings = [...confirmed, ...refuted, ...unresolved];

      const analysisResult = await generateHypotheses(data, learnings);
      // Initialize hypotheses with 'Pending' status
      analysisResult.hypotheses = analysisResult.hypotheses.map(h => ({
        ...h,
        status: 'Pending'
      }));
      
      const newHistory = [analysisResult, ...history].slice(0, 20); // Keep last 20
      setHistory(newHistory);
      setCurrentIndex(0);
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : 'An unexpected error occurred during processing.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateStatus = async (analysisId: string, id: string, status: Status) => {
    if (currentIndex === -1) return;
    try {
      await updateExperimentStatus({ analysisId, hypothesisId: id, status });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update experiment status.';
      setError(message);
      return;
    }

    const newHistory = [...history];
    const currentResult = { ...newHistory[currentIndex] };
    currentResult.hypotheses = currentResult.hypotheses.map(h => 
      h.id === id ? { ...h, status } : h
    );
    newHistory[currentIndex] = currentResult;
    setHistory(newHistory);
  };

  const deleteHistoryItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const newHistory = history.filter(item => item.id !== id);
    setHistory(newHistory);
    if (currentIndex !== -1 && history[currentIndex].id === id) {
      setCurrentIndex(newHistory.length > 0 ? 0 : -1);
    } else if (currentIndex !== -1) {
      // Adjust index if needed
      const newIdx = newHistory.findIndex(item => item.id === history[currentIndex].id);
      setCurrentIndex(newIdx);
    }
  };

  const clearHistory = () => {
    if (window.confirm('Clear all analysis history?')) {
      setHistory([]);
      setCurrentIndex(-1);
      localStorage.removeItem(STORAGE_KEY);
    }
  };

  const currentResult = currentIndex !== -1 ? history[currentIndex] : null;
  const sentLearningStats = (() => {
    const allLearnings = history.flatMap(item =>
      item.hypotheses
        .filter(h => h.status === 'Confirmed' || h.status === 'Refuted' || h.status === 'Unresolved')
        .map(h => ({ status: h.status }))
    );

    const confirmed = allLearnings.filter(l => l.status === 'Confirmed').slice(0, 4);
    const refuted = allLearnings.filter(l => l.status === 'Refuted').slice(0, 3);
    const unresolved = allLearnings.filter(l => l.status === 'Unresolved').slice(0, 3);

    return {
      hasAny: allLearnings.length > 0,
      confirmed: confirmed.length,
      refuted: refuted.length,
      unresolved: unresolved.length,
    };
  })();

  return (
    <div className="min-h-screen bg-bg text-ink selection:bg-ink selection:text-bg flex">
      {/* History Sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-50 w-80 bg-bg border-r border-line transform transition-transform duration-300 ease-in-out ${showHistory ? 'translate-x-0' : '-translate-x-full'} lg:relative lg:translate-x-0`}>
        <div className="h-full flex flex-col">
          <div className="p-6 border-b border-line flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4" />
              <h2 className="text-xs font-bold uppercase tracking-widest">Analysis History</h2>
            </div>
            {history.length > 0 && (
              <button onClick={clearHistory} className="p-1 hover:bg-ink hover:text-bg transition-colors" title="Clear All">
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          
          <div className="flex-grow overflow-y-auto">
            {history.length === 0 ? (
              <div className="p-8 text-center opacity-30">
                <p className="text-[10px] uppercase tracking-widest">No history found</p>
              </div>
            ) : (
              <div className="divide-y divide-line/10">
                {history.map((item, idx) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setCurrentIndex(idx);
                      if (window.innerWidth < 1024) setShowHistory(false);
                    }}
                    className={`w-full p-4 text-left hover:bg-ink/5 transition-colors group relative ${currentIndex === idx ? 'bg-ink/5 border-l-4 border-ink' : 'border-l-4 border-transparent'}`}
                  >
                    <div className="flex justify-between items-start mb-1">
                      <div className="flex flex-col">
                        <span className="text-[9px] font-mono opacity-40">[{item.hypotheses.length} Hypotheses]</span>
                        <span className="text-[8px] opacity-30 mt-0.5">
                          {new Date(item.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button 
                          onClick={(e) => deleteHistoryItem(item.id, e)}
                          className="opacity-0 group-hover:opacity-40 hover:!opacity-100 p-1 hover:bg-red-100 hover:text-red-900 transition-all"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                        <ChevronRight className={`w-3 h-3 transition-transform ${currentIndex === idx ? 'translate-x-1' : 'opacity-0 group-hover:opacity-100'}`} />
                      </div>
                    </div>
                    <p className="text-xs font-bold line-clamp-2 uppercase tracking-tight pr-4">{item.dataReceived}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-grow flex flex-col min-h-screen relative">
        <button 
          onClick={() => setShowHistory(!showHistory)}
          className="lg:hidden fixed bottom-6 right-6 z-50 p-4 bg-ink text-bg rounded-full shadow-xl"
        >
          <History className="w-6 h-6" />
        </button>

        <div className="max-w-5xl mx-auto w-full border-x border-line min-h-screen flex flex-col bg-bg">
          <Header />
          
          <main className="flex-grow">
            {sentLearningStats.hasAny && (
              <div className="px-8 py-2 border-b border-line bg-ink/5 flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                <span className="text-[9px] uppercase font-bold tracking-widest opacity-60">
                  Compounding Intelligence Active (Sent): Confirmed: {sentLearningStats.confirmed}/4 | Refuted: {sentLearningStats.refuted}/3 | Unresolved: {sentLearningStats.unresolved}/3
                </span>
              </div>
            )}
            <DataInput onProcess={handleProcess} isLoading={isLoading} />
            
            {error && (
              <div className="p-8 border-b border-line bg-red-50 text-red-900 flex items-center gap-4">
                <AlertCircle className="w-6 h-6 shrink-0" />
                <div>
                  <h3 className="font-bold uppercase text-xs tracking-widest mb-1">System Error</h3>
                  <p className="text-sm">{error}</p>
                </div>
              </div>
            )}

            {isLoading && (
              <div className="p-32 flex flex-col items-center justify-center gap-4 opacity-50">
                <Loader2 className="w-12 h-12 animate-spin" />
                <p className="col-header">Reasoning across complexity...</p>
              </div>
            )}

            {currentResult && !isLoading && (
              <HypothesisDisplay 
                result={currentResult} 
                onUpdateStatus={handleUpdateStatus} 
              />
            )}
            
            {!currentResult && !isLoading && !error && (
              <div className="p-32 flex flex-col items-center justify-center gap-4 opacity-20">
                <p className="col-header">Awaiting Data Input</p>
              </div>
            )}
          </main>

          <footer className="p-8 border-t border-line flex justify-between items-center bg-ink text-bg">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase font-bold tracking-[0.2em]">Mythos Engine v1.5.0</span>
              <span className="text-[10px] opacity-50 uppercase tracking-widest">Clinical SEO Reasoning Layer</span>
            </div>
            <div className="text-[10px] opacity-50 uppercase tracking-widest">
              © {new Date().getFullYear()} Mythos Framework
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
