import { useEffect, useState } from 'react';
import { Database, Play, Loader2 } from 'lucide-react';
import { motion } from 'motion/react';
import { getGscAuthUrl, getGscProperties, getGscStatus, importGscData, selectGscProperty, type GscProperty } from '../lib/gsc';

interface DataInputProps {
  onProcess: (data: string) => void;
  isLoading: boolean;
}

export default function DataInput({ onProcess, isLoading }: DataInputProps) {
  const [data, setData] = useState('');
  const [gscConfigured, setGscConfigured] = useState(false);
  const [gscConnected, setGscConnected] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState<string>('');
  const [properties, setProperties] = useState<GscProperty[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [gscError, setGscError] = useState<string | null>(null);
  const minChars = 200;
  const trimmed = data.trim();
  const remaining = Math.max(0, minChars - trimmed.length);
  const canSubmit = trimmed.length >= minChars && !isLoading;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (trimmed.length >= minChars) {
      onProcess(trimmed);
    }
  };

  const refreshGscState = async () => {
    try {
      setGscError(null);
      const status = await getGscStatus();
      setGscConfigured(status.configured);
      setGscConnected(status.connected);
      setSelectedProperty(status.selectedProperty || '');
      if (status.connected) {
        const list = await getGscProperties();
        setProperties(list);
      } else {
        setProperties([]);
      }
    } catch (error) {
      setGscError(error instanceof Error ? error.message : 'Failed to load GSC status');
    }
  };

  useEffect(() => {
    refreshGscState();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('gsc_connected') === '1') {
      refreshGscState();
      params.delete('gsc_connected');
      const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', next);
    }
  }, []);

  const handleConnect = async () => {
    try {
      setIsConnecting(true);
      setGscError(null);
      const returnTo = window.location.origin + window.location.pathname + window.location.search;
      const authUrl = await getGscAuthUrl(returnTo);
      window.location.href = authUrl;
    } catch (error) {
      setGscError(error instanceof Error ? error.message : 'Failed to connect to GSC');
      setIsConnecting(false);
    }
  };

  const handleSelectProperty = async (siteUrl: string) => {
    try {
      setGscError(null);
      setSelectedProperty(siteUrl);
      await selectGscProperty(siteUrl);
    } catch (error) {
      setGscError(error instanceof Error ? error.message : 'Failed to select property');
    }
  };

  const handleImport = async () => {
    try {
      setIsImporting(true);
      setGscError(null);
      const imported = await importGscData(selectedProperty || undefined);
      setData(imported.rawData || '');
    } catch (error) {
      setGscError(error instanceof Error ? error.message : 'Failed to import GSC data');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <section className="p-8 border-b border-line">
      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5" />
            <h2 className="text-xl font-bold uppercase tracking-tight">Input Raw Data</h2>
          </div>
          <span className="col-header">GSC, Crawl, or Keyword Data</span>
        </div>
        
        <div className="relative">
          <textarea
            value={data}
            onChange={(e) => setData(e.target.value)}
            placeholder="Paste raw SEO data here (GSC exports, crawl data, competitor URLs, etc.)..."
            className="w-full h-64 bg-transparent border border-line p-4 font-mono text-sm focus:outline-none focus:ring-1 focus:ring-ink resize-none placeholder:opacity-30"
            disabled={isLoading}
          />
          <div className="absolute top-4 right-4">
            {trimmed.length > 0 && trimmed.length < minChars && (
              <span className="text-[10px] uppercase font-bold tracking-widest opacity-50">
                Add {remaining} more characters
              </span>
            )}
          </div>
          <div className="absolute bottom-4 right-4 flex gap-4">
            <button
              type="button"
              onClick={() => setData('')}
              className="px-4 py-2 text-xs uppercase font-bold border border-line hover:bg-ink hover:text-bg transition-colors"
              disabled={isLoading}
            >
              Clear
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex items-center gap-2 px-6 py-2 bg-ink text-bg text-xs uppercase font-bold hover:opacity-90 disabled:opacity-30 transition-all"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Processing...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  Generate Hypotheses
                </>
              )}
            </button>
          </div>
        </div>

        <div className="p-4 border border-line/30 bg-ink/5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h4 className="text-xs font-bold uppercase tracking-widest">Google Search Console Import</h4>
            {!gscConnected ? (
              <button
                type="button"
                onClick={handleConnect}
                disabled={!gscConfigured || isConnecting}
                className="px-4 py-2 text-xs uppercase font-bold border border-line hover:bg-ink hover:text-bg transition-colors disabled:opacity-30"
              >
                {isConnecting ? 'Connecting...' : 'Connect Google Search Console'}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={refreshGscState}
                  className="px-3 py-2 text-[10px] uppercase font-bold border border-line hover:bg-ink hover:text-bg transition-colors"
                >
                  Refresh Sites
                </button>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={isImporting || !selectedProperty}
                  className="px-4 py-2 text-xs uppercase font-bold border border-line hover:bg-ink hover:text-bg transition-colors disabled:opacity-30"
                >
                  {isImporting ? 'Importing...' : 'Import Last 28d vs Previous 28d'}
                </button>
              </div>
            )}
          </div>

          {!gscConnected && gscConfigured && (
            <p className="text-[10px] opacity-60 uppercase tracking-wider mb-2">
              Click "Connect Google Search Console" to authorize once.
            </p>
          )}

          {!gscConfigured && (
            <p className="text-[10px] opacity-60 uppercase tracking-wider">
              Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in .env first.
            </p>
          )}

          {gscConnected && (
            <div className="flex flex-col gap-2">
              <label className="text-[10px] uppercase tracking-widest opacity-50">Selected Property</label>
              <select
                value={selectedProperty}
                onChange={(e) => handleSelectProperty(e.target.value)}
                className="bg-transparent border border-line p-2 text-xs font-mono"
              >
                <option value="">Choose property...</option>
                {properties.map((p) => (
                  <option key={p.siteUrl} value={p.siteUrl}>
                    {p.siteUrl}
                  </option>
                ))}
              </select>
            </div>
          )}

          {gscError && (
            <p className="text-[10px] text-red-700 uppercase tracking-wider mt-2">{gscError}</p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-4">
          <div className="p-4 border border-line/30 bg-ink/5">
            <h4 className="text-[10px] font-bold uppercase tracking-widest mb-2">GSC Signals</h4>
            <p className="text-[10px] opacity-60 leading-relaxed">
              Query data, impression trends, CTR shifts, and position volatility. 
              Best for: Identifying low-hanging fruit.
            </p>
          </div>
          <div className="p-4 border border-line/30 bg-ink/5">
            <h4 className="text-[10px] font-bold uppercase tracking-widest mb-2">Crawl Data</h4>
            <p className="text-[10px] opacity-60 leading-relaxed">
              Status codes, internal link depth, canonical mismatches, and H1/Title inventories.
            </p>
          </div>
          <div className="p-4 border border-line/30 bg-ink/5">
            <h4 className="text-[10px] font-bold uppercase tracking-widest mb-2">Competitor URLs</h4>
            <p className="text-[10px] opacity-60 leading-relaxed">
              Top-ranking page structures, content gaps, and SERP feature dominance.
            </p>
          </div>
        </div>
      </form>
    </section>
  );
}
