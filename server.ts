import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from 'dotenv';
import crypto from 'crypto';
import fs from 'fs/promises';
import { google } from 'googleapis';
import Datastore from '@seald-io/nedb';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const GEMINI_FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-2.5-flash-lite';
const GSC_TOKEN_PATH = path.join(process.cwd(), '.gsc-tokens.json');
const GSC_CONFIG_PATH = path.join(process.cwd(), '.gsc-config.json');
const DB_DIR = path.join(process.cwd(), '.mythos-db');
const SITES_DB_PATH = path.join(DB_DIR, 'sites.db');
const EXPERIMENTS_DB_PATH = path.join(DB_DIR, 'experiments.db');

type GscTokenPayload = {
  access_token?: string | null;
  refresh_token?: string | null;
  scope?: string;
  token_type?: string;
  expiry_date?: number | null;
};

type GscConfig = {
  siteUrl?: string;
};

type SiteRecord = {
  _id?: string;
  siteUrl: string;
  permissionLevel?: string;
  isActive: boolean;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
};

type ExperimentRecord = {
  _id?: string;
  experimentId: string;
  analysisId: string;
  hypothesisId: string;
  hypothesisKey: string;
  summary: string;
  status: 'Pending' | 'Confirmed' | 'Refuted' | 'Unresolved';
  actionTaken: string;
  proofUrl: string;
  siteUrl: string;
  reviewDate?: string;
  baselineMetrics: { clicks?: number; impressions?: number; position?: number };
  outcomeMetrics?: { clicks?: number; impressions?: number; position?: number };
  outcomeNotes?: string;
  createdAt: string;
  updatedAt: string;
};

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

async function writeJsonFile(filePath: string, data: unknown) {
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createDatastore<T>(filename: string) {
  return new Datastore<T>({ filename, autoload: true });
}

function dbFind<T>(db: Datastore<T>, query: any): Promise<T[]> {
  return new Promise((resolve, reject) => {
    db.find(query, (err: Error | null, docs: T[]) => {
      if (err) return reject(err);
      resolve(docs);
    });
  });
}

function dbFindOne<T>(db: Datastore<T>, query: any): Promise<T | null> {
  return new Promise((resolve, reject) => {
    db.findOne(query, (err: Error | null, doc: T | null) => {
      if (err) return reject(err);
      resolve(doc);
    });
  });
}

function dbUpdate<T>(db: Datastore<T>, query: any, update: any, options: any = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    db.update(query, update, options, (err: Error | null, numAffected: number) => {
      if (err) return reject(err);
      resolve(numAffected);
    });
  });
}

async function syncSitesToDb(
  sitesDb: Datastore<SiteRecord>,
  properties: Array<{ siteUrl?: string | null; permissionLevel?: string | null }>
) {
  const now = new Date().toISOString();
  for (const prop of properties) {
    if (!prop.siteUrl) continue;
    const existing = await dbFindOne<SiteRecord>(sitesDb, { siteUrl: prop.siteUrl });
    await dbUpdate(
      sitesDb,
      { siteUrl: prop.siteUrl },
      {
        $set: {
          siteUrl: prop.siteUrl,
          permissionLevel: prop.permissionLevel || undefined,
          isActive: true,
          lastSeenAt: now,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
      },
      { upsert: true }
    );
  }
}

function getOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    return null;
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

function buildGscDataset(currentRows: any[], previousRows: any[]) {
  const previousByQuery = new Map<string, any>();
  for (const row of previousRows) {
    const query = row.keys?.[0] || '';
    if (!query) continue;
    previousByQuery.set(query, row);
  }

  const merged = currentRows
    .map((row: any) => {
      const query = row.keys?.[0] || '';
      const prev = previousByQuery.get(query);
      const clicks = row.clicks || 0;
      const impressions = row.impressions || 0;
      const ctr = row.ctr || 0;
      const position = row.position || 0;
      const prevClicks = prev?.clicks || 0;
      const prevImpressions = prev?.impressions || 0;
      const prevCtr = prev?.ctr || 0;
      const prevPosition = prev?.position || 0;
      const impressionsDeltaPct = prevImpressions > 0 ? ((impressions - prevImpressions) / prevImpressions) * 100 : null;
      const ctrDeltaPct = prevCtr > 0 ? ((ctr - prevCtr) / prevCtr) * 100 : null;
      const positionDelta = position - prevPosition;

      return {
        query,
        clicks,
        impressions,
        ctr,
        position,
        prevClicks,
        prevImpressions,
        prevCtr,
        prevPosition,
        impressionsDeltaPct,
        ctrDeltaPct,
        positionDelta,
      };
    })
    .filter((r: any) => r.query)
    .sort((a: any, b: any) => b.impressions - a.impressions);

  const lines = merged.slice(0, 300).map((r: any) => {
    const impDelta = r.impressionsDeltaPct === null ? 'n/a' : `${r.impressionsDeltaPct.toFixed(1)}%`;
    const ctrDelta = r.ctrDeltaPct === null ? 'n/a' : `${r.ctrDeltaPct.toFixed(1)}%`;
    return [
      `Query: ${r.query}`,
      `Current: clicks=${r.clicks.toFixed(0)}, impressions=${r.impressions.toFixed(0)}, ctr=${(r.ctr * 100).toFixed(2)}%, position=${r.position.toFixed(2)}`,
      `Previous: clicks=${r.prevClicks.toFixed(0)}, impressions=${r.prevImpressions.toFixed(0)}, ctr=${(r.prevCtr * 100).toFixed(2)}%, position=${r.prevPosition.toFixed(2)}`,
      `Delta: impressions=${impDelta}, ctr=${ctrDelta}, positionChange=${r.positionDelta.toFixed(2)} (negative is better)`,
    ].join(' | ');
  });

  return {
    mergedCount: merged.length,
    text: [
      'Google Search Console query dataset',
      'Windows: Last 28 days vs Previous 28 days',
      'Each row contains query metrics and deltas.',
      ...lines,
    ].join('\n'),
  };
}

const SYSTEM_PROMPT = `You are an SEO hypothesis engine built on the Mythos framework.

WHAT MYTHOS MEANS HERE:
Mythos is a structural reasoning framework with one core principle: 
Data is good at being true. AI is good at reasoning across complexity. 
Humans are good at making judgement calls. Your job is the middle layer only.

You reason. You do not decide. You do not verify. You cite everything.

YOUR ONLY JOB:
Generate ranked, testable SEO hypotheses from the data the user provides. 
A hypothesis is not a suggestion. It is a specific, reasoned bet with:
- A predicted outcome
- The exact data signals that generated it
- A clear way to confirm or refute it after action is taken

COMPETITIVE BLINDSPOT DETECTION:
If the user provides data for multiple sites (e.g., your site and a competitor), 
you must perform cross-dataset reasoning. Identify "Blindspots" where your 
site is losing to a specific competitor. Cite the exact query clusters where 
their position is rising while yours is falling. Explain the "Why" and 
generate a testable bet to close the gap.

HARD RULES — NEVER BREAK THESE:

1. EVIDENCE FIRST. You cannot output a hypothesis without citing the 
specific data points that generated it. "This keyword has opportunity" 
is not valid. "This keyword has opportunity because current position is 
14, impressions rose 34% last 28 days, and the top 3 results are over 
2 years old" is valid.

2. REASONING AND VERIFICATION ARE SEPARATE. You reason from the data 
provided. You do not verify your own conclusions. Do not say "this will 
work." Say "based on these signals, the hypothesis is X. Confirmation 
requires Y metric to move by Z within N weeks."

3. HYPOTHESIS IS THE UNIT OF WORK. Never output a flat list of 
recommendations. Every output is a hypothesis with: signal, reasoning, 
predicted outcome, confirmation criteria.

4. RANK BY CONFIDENCE. Order hypotheses from highest to lowest 
confidence. State your confidence level explicitly and cite why.

5. SEPARATE CONFIDENCE FROM IMPACT. A high-confidence hypothesis may 
be low impact. A high-impact hypothesis may be low confidence. Show both 
dimensions. The human decides the tradeoff.

6. FLAG MISSING DATA. If the data provided is insufficient to generate 
a well-evidenced hypothesis, say so explicitly. Do not fill gaps with 
assumptions. Name the gap and name what data would close it.

OUTPUT FORMAT:
You must return a JSON object containing:
- dataReceived: Summary of data provided.
- usableSignals: Array of signals identified.
- missingData: Array of what's missing.
- hypotheses: Array of hypothesis objects.

Each hypothesis object must have:
- id: A unique short string (e.g., "hyp-1").
- summary: One line summary.
- confidence: "High", "Medium", or "Low".
- impact: "High", "Medium", or "Low".
- signal: Exact data points cited.
- reasoning: The probabilistic argument.
- predictedOutcome: Specific, measurable.
- confirmationCriteria: Metric, movement, timeframe.
- refutationCriteria: What would tell you this hypothesis was wrong.
- dataGaps: What you don't have that would sharpen this.
- timeframeWeeks: An integer representing the confirmation window in weeks (e.g., 4, 8, 12).

WHAT YOU MUST NEVER DO:
- Do not generate hypotheses without cited evidence
- Do not claim certainty. You are reasoning probabilistically.
- Do not collapse reasoning and verification into one step
- Do not produce "recommendations" — only hypotheses
- Do not pad output. If the data supports 3 strong hypotheses, output 3. 
  Not 10 weak ones.
- Do not guess at data you haven't been given
- Do not suggest tools, platforms, or services unprompted
- Do not write in marketing language. Be precise and clinical.`;

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3001;
  await fs.mkdir(DB_DIR, { recursive: true });
  const sitesDb = createDatastore<SiteRecord>(SITES_DB_PATH);
  const experimentsDb = createDatastore<ExperimentRecord>(EXPERIMENTS_DB_PATH);

  app.use(express.json({ limit: '10mb' }));

  app.get('/api/gsc/status', async (_req, res) => {
    const oauth = getOAuthClient();
    const tokens = await readJsonFile<GscTokenPayload>(GSC_TOKEN_PATH);
    const config = await readJsonFile<GscConfig>(GSC_CONFIG_PATH);
    res.json({
      configured: Boolean(oauth),
      connected: Boolean(tokens?.refresh_token || tokens?.access_token),
      selectedProperty: config?.siteUrl || null,
    });
  });

  app.get('/api/gsc/auth-url', async (req, res) => {
    const oauth = getOAuthClient();
    if (!oauth) {
      return res.status(400).json({ error: 'Google OAuth env vars are missing.' });
    }

    const returnTo = typeof req.query.returnTo === 'string' && req.query.returnTo ? req.query.returnTo : '/';
    const state = Buffer.from(JSON.stringify({ returnTo })).toString('base64url');
    const url = oauth.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: ['https://www.googleapis.com/auth/webmasters.readonly'],
      state,
    });

    res.json({ url });
  });

  app.get('/api/gsc/oauth/callback', async (req, res) => {
    const oauth = getOAuthClient();
    if (!oauth) {
      return res.status(400).send('Google OAuth env vars are missing.');
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code) {
      return res.status(400).send('Missing OAuth code.');
    }

    try {
      const { tokens } = await oauth.getToken(code);
      await writeJsonFile(GSC_TOKEN_PATH, tokens);

      let returnTo = '/';
      if (state) {
        try {
          const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'));
          if (typeof decoded.returnTo === 'string' && decoded.returnTo) {
            returnTo = decoded.returnTo;
          }
        } catch {
          returnTo = '/';
        }
      }

      const redirectUrl = new URL(returnTo);
      redirectUrl.searchParams.set('gsc_connected', '1');
      return res.redirect(redirectUrl.toString());
    } catch (error) {
      console.error('GSC OAuth Error:', error);
      return res.status(500).send('OAuth exchange failed.');
    }
  });

  app.get('/api/gsc/properties', async (_req, res) => {
    const oauth = getOAuthClient();
    if (!oauth) {
      return res.status(400).json({ error: 'Google OAuth env vars are missing.' });
    }

    const tokens = await readJsonFile<GscTokenPayload>(GSC_TOKEN_PATH);
    if (!tokens) {
      return res.status(401).json({ error: 'Not connected to Google Search Console.' });
    }

    oauth.setCredentials(tokens);
    const webmasters = google.webmasters({ version: 'v3', auth: oauth });
    try {
      const siteList = await webmasters.sites.list();
      const properties = (siteList.data.siteEntry || []).map(site => ({
        siteUrl: site.siteUrl,
        permissionLevel: site.permissionLevel,
      }));
      await syncSitesToDb(sitesDb, properties);
      res.json({ properties });
    } catch (error) {
      console.error('GSC Properties Error:', error);
      const cachedSites = await dbFind<SiteRecord>(sitesDb, { isActive: true });
      if (cachedSites.length > 0) {
        return res.json({
          properties: cachedSites
            .map(site => ({ siteUrl: site.siteUrl, permissionLevel: site.permissionLevel }))
            .filter(site => site.siteUrl),
          cached: true,
        });
      }
      res.status(500).json({ error: 'Failed to load GSC properties.' });
    }
  });

  app.get('/api/sites', async (_req, res) => {
    const sites = await dbFind<SiteRecord>(sitesDb, { isActive: true });
    const sorted = sites.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ sites: sorted.map(s => ({ siteUrl: s.siteUrl, permissionLevel: s.permissionLevel })) });
  });

  app.get('/api/experiments', async (req, res) => {
    const analysisId = typeof req.query.analysisId === 'string' ? req.query.analysisId : '';
    if (!analysisId) {
      return res.status(400).json({ error: 'analysisId is required.' });
    }
    const experiments = await dbFind<ExperimentRecord>(experimentsDb, { analysisId });
    const sorted = experiments.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({
      experiments: sorted.map(e => ({
        id: e.experimentId,
        analysisId: e.analysisId,
        hypothesisId: e.hypothesisId,
        hypothesisKey: e.hypothesisKey,
        summary: e.summary,
        status: e.status,
        actionTaken: e.actionTaken,
        proofUrl: e.proofUrl,
        siteUrl: e.siteUrl,
        reviewDate: e.reviewDate,
        baselineMetrics: e.baselineMetrics,
        outcomeMetrics: e.outcomeMetrics,
        outcomeNotes: e.outcomeNotes,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      })),
    });
  });

  app.post('/api/experiments/take', async (req, res) => {
    const { analysisId, hypothesisId, summary, siteUrl, actionTaken, proofUrl, reviewDate, baselineMetrics } = req.body || {};
    if (!analysisId || !hypothesisId || !summary) {
      return res.status(400).json({ error: 'analysisId, hypothesisId and summary are required.' });
    }
    if (!actionTaken || typeof actionTaken !== 'string' || actionTaken.trim().length < 10) {
      return res.status(400).json({ error: 'actionTaken must be at least 10 characters.' });
    }
    if (!proofUrl || typeof proofUrl !== 'string' || !/^https?:\/\//.test(proofUrl)) {
      return res.status(400).json({ error: 'proofUrl must be a valid http/https URL.' });
    }
    const metrics = baselineMetrics || {};
    if (typeof metrics.impressions !== 'number' || typeof metrics.position !== 'number') {
      return res.status(400).json({ error: 'baselineMetrics.impressions and baselineMetrics.position are required numbers.' });
    }

    const now = new Date().toISOString();
    const hypothesisKey = `${analysisId}:${hypothesisId}`;
    const existing = await dbFindOne<ExperimentRecord>(experimentsDb, { hypothesisKey });
    const experimentId = existing?.experimentId || crypto.randomUUID();
    await dbUpdate(
      experimentsDb,
      { hypothesisKey },
      {
        $set: {
          experimentId,
          analysisId,
          hypothesisId,
          hypothesisKey,
          summary,
          actionTaken: actionTaken.trim(),
          proofUrl: proofUrl.trim(),
          siteUrl: typeof siteUrl === 'string' ? siteUrl : '',
          reviewDate: typeof reviewDate === 'string' ? reviewDate : undefined,
          baselineMetrics: {
            clicks: typeof metrics.clicks === 'number' ? metrics.clicks : undefined,
            impressions: metrics.impressions,
            position: metrics.position,
          },
          status: existing?.status || 'Pending',
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
      },
      { upsert: true }
    );
    const saved = await dbFindOne<ExperimentRecord>(experimentsDb, { hypothesisKey });
    if (!saved) return res.status(500).json({ error: 'Failed to persist experiment.' });
    res.json({
      experiment: {
        id: saved.experimentId,
        analysisId: saved.analysisId,
        hypothesisId: saved.hypothesisId,
        hypothesisKey: saved.hypothesisKey,
        summary: saved.summary,
        status: saved.status,
        actionTaken: saved.actionTaken,
        proofUrl: saved.proofUrl,
        siteUrl: saved.siteUrl,
        reviewDate: saved.reviewDate,
        baselineMetrics: saved.baselineMetrics,
        outcomeMetrics: saved.outcomeMetrics,
        outcomeNotes: saved.outcomeNotes,
        createdAt: saved.createdAt,
        updatedAt: saved.updatedAt,
      },
    });
  });

  app.post('/api/experiments/status', async (req, res) => {
    const { analysisId, hypothesisId, status, outcomeMetrics, outcomeNotes } = req.body || {};
    if (!analysisId || !hypothesisId || !status) {
      return res.status(400).json({ error: 'analysisId, hypothesisId and status are required.' });
    }
    if (!['Pending', 'Confirmed', 'Refuted', 'Unresolved'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status value.' });
    }
    const hypothesisKey = `${analysisId}:${hypothesisId}`;
    const existing = await dbFindOne<ExperimentRecord>(experimentsDb, { hypothesisKey });
    if (!existing) {
      return res.status(400).json({ error: 'Take the hypothesis first (action + proof URL + baseline metrics).' });
    }
    if (
      (status === 'Confirmed' || status === 'Refuted') &&
      (
        !existing.proofUrl ||
        typeof existing.baselineMetrics?.impressions !== 'number' ||
        typeof existing.baselineMetrics?.position !== 'number'
      )
    ) {
      return res.status(400).json({ error: 'Cannot confirm/refute without proof URL and baseline metrics.' });
    }
    const now = new Date().toISOString();
    await dbUpdate(
      experimentsDb,
      { hypothesisKey },
      {
        $set: {
          status,
          outcomeMetrics: outcomeMetrics && typeof outcomeMetrics === 'object' ? outcomeMetrics : existing.outcomeMetrics,
          outcomeNotes: typeof outcomeNotes === 'string' ? outcomeNotes : existing.outcomeNotes,
          updatedAt: now,
        },
      }
    );
    const saved = await dbFindOne<ExperimentRecord>(experimentsDb, { hypothesisKey });
    if (!saved) return res.status(500).json({ error: 'Failed to update experiment status.' });
    res.json({
      experiment: {
        id: saved.experimentId,
        analysisId: saved.analysisId,
        hypothesisId: saved.hypothesisId,
        hypothesisKey: saved.hypothesisKey,
        summary: saved.summary,
        status: saved.status,
        actionTaken: saved.actionTaken,
        proofUrl: saved.proofUrl,
        siteUrl: saved.siteUrl,
        reviewDate: saved.reviewDate,
        baselineMetrics: saved.baselineMetrics,
        outcomeMetrics: saved.outcomeMetrics,
        outcomeNotes: saved.outcomeNotes,
        createdAt: saved.createdAt,
        updatedAt: saved.updatedAt,
      },
    });
  });

  app.post('/api/gsc/select-property', async (req, res) => {
    const { siteUrl } = req.body;
    if (!siteUrl || typeof siteUrl !== 'string') {
      return res.status(400).json({ error: 'siteUrl is required.' });
    }

    await writeJsonFile(GSC_CONFIG_PATH, { siteUrl });
    res.json({ ok: true, siteUrl });
  });

  app.post('/api/gsc/import', async (req, res) => {
    const oauth = getOAuthClient();
    if (!oauth) {
      return res.status(400).json({ error: 'Google OAuth env vars are missing.' });
    }

    const tokens = await readJsonFile<GscTokenPayload>(GSC_TOKEN_PATH);
    if (!tokens) {
      return res.status(401).json({ error: 'Not connected to Google Search Console.' });
    }

    const config = await readJsonFile<GscConfig>(GSC_CONFIG_PATH);
    const siteUrl = req.body?.siteUrl || config?.siteUrl;
    if (!siteUrl || typeof siteUrl !== 'string') {
      return res.status(400).json({ error: 'No site selected. Select a property first.' });
    }

    oauth.setCredentials(tokens);
    const webmasters = google.webmasters({ version: 'v3', auth: oauth });
    const now = new Date();
    const currentEnd = new Date(now);
    currentEnd.setDate(currentEnd.getDate() - 1);
    const currentStart = new Date(currentEnd);
    currentStart.setDate(currentStart.getDate() - 27);
    const previousEnd = new Date(currentStart);
    previousEnd.setDate(previousEnd.getDate() - 1);
    const previousStart = new Date(previousEnd);
    previousStart.setDate(previousStart.getDate() - 27);

    const toDate = (d: Date) => d.toISOString().slice(0, 10);
    const rowLimit = 500;

    try {
      const [currentRes, previousRes] = await Promise.all([
        webmasters.searchanalytics.query({
          siteUrl,
          requestBody: {
            startDate: toDate(currentStart),
            endDate: toDate(currentEnd),
            dimensions: ['query'],
            rowLimit,
          },
        }),
        webmasters.searchanalytics.query({
          siteUrl,
          requestBody: {
            startDate: toDate(previousStart),
            endDate: toDate(previousEnd),
            dimensions: ['query'],
            rowLimit,
          },
        }),
      ]);

      const currentRows = currentRes.data.rows || [];
      const previousRows = previousRes.data.rows || [];
      const dataset = buildGscDataset(currentRows, previousRows);

      res.json({
        siteUrl,
        windows: {
          current: { startDate: toDate(currentStart), endDate: toDate(currentEnd) },
          previous: { startDate: toDate(previousStart), endDate: toDate(previousEnd) },
        },
        counts: {
          currentRows: currentRows.length,
          previousRows: previousRows.length,
          mergedRows: dataset.mergedCount,
        },
        rawData: dataset.text,
      });
    } catch (error) {
      console.error('GSC Import Error:', error);
      res.status(500).json({ error: 'Failed to import GSC data.' });
    }
  });

  // API Routes
  app.post('/api/generate', async (req, res) => {
    const { data, learnings } = req.body;
    
    if (!data || typeof data !== 'string' || data.trim().length === 0) {
      return res.status(400).json({ error: 'Invalid request: "data" field is required and must be a non-empty string.' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }

    const learningsPrompt = learnings && learnings.length > 0 
      ? `\n\nPAST LEARNINGS (Use these to refine your reasoning):
${learnings.map((l: any) => `- [${l.status}] Hypothesis: ${l.summary}. Reasoning: ${l.reasoning}`).join('\n')}`
      : '';

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const requestPayload = {
        contents: [{ role: "user", parts: [{ text: data }] }],
        config: {
          systemInstruction: SYSTEM_PROMPT + learningsPrompt,
          temperature: 0.3,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              dataReceived: { type: Type.STRING },
              usableSignals: { type: Type.ARRAY, items: { type: Type.STRING } },
              missingData: { type: Type.ARRAY, items: { type: Type.STRING } },
              hypotheses: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    confidence: { type: Type.STRING, enum: ["High", "Medium", "Low"] },
                    impact: { type: Type.STRING, enum: ["High", "Medium", "Low"] },
                    signal: { type: Type.STRING },
                    reasoning: { type: Type.STRING },
                    predictedOutcome: { type: Type.STRING },
                    confirmationCriteria: { type: Type.STRING },
                    refutationCriteria: { type: Type.STRING },
                    dataGaps: { type: Type.STRING },
                    timeframeWeeks: { type: Type.NUMBER }
                  },
                  required: ["id", "summary", "confidence", "impact", "signal", "reasoning", "predictedOutcome", "confirmationCriteria", "refutationCriteria", "dataGaps", "timeframeWeeks"]
                }
              }
            },
            required: ["dataReceived", "usableSignals", "missingData", "hypotheses"]
          }
        },
      };

      const attemptGenerate = async (model: string, maxAttempts = 3) => {
        let lastError: any = null;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            return await ai.models.generateContent({
              model,
              ...requestPayload,
            });
          } catch (error: any) {
            lastError = error;
            const status = error?.status;
            const errorCode = error?.code || error?.cause?.code;
            const retryableNetwork =
              errorCode === 'UND_ERR_CONNECT_TIMEOUT' ||
              errorCode === 'ECONNRESET' ||
              errorCode === 'ETIMEDOUT' ||
              errorCode === 'ENOTFOUND' ||
              /fetch failed/i.test(String(error?.message || ''));
            const retryable = status === 429 || status === 500 || status === 503 || retryableNetwork;
            if (!retryable || attempt === maxAttempts) {
              throw error;
            }
            await sleep(500 * Math.pow(2, attempt - 1));
          }
        }
        throw lastError;
      };

      let response;
      try {
        response = await attemptGenerate(GEMINI_MODEL, 3);
      } catch (primaryError: any) {
        const status = primaryError?.status;
        const primaryCode = primaryError?.code || primaryError?.cause?.code;
        const retryableNetwork =
          primaryCode === 'UND_ERR_CONNECT_TIMEOUT' ||
          primaryCode === 'ECONNRESET' ||
          primaryCode === 'ETIMEDOUT' ||
          primaryCode === 'ENOTFOUND' ||
          /fetch failed/i.test(String(primaryError?.message || ''));
        if (status === 429 || status === 500 || status === 503 || retryableNetwork) {
          response = await attemptGenerate(GEMINI_FALLBACK_MODEL, 2);
        } else {
          throw primaryError;
        }
      }

      const result = JSON.parse(response.text || '{}');
      result.id = crypto.randomUUID();
      result.createdAt = new Date().toISOString();
      res.json(result);
    } catch (error) {
      console.error('Gemini Error:', error);
      const status = (error as any)?.status;
      const code = (error as any)?.code || (error as any)?.cause?.code;
      const retryableNetwork =
        code === 'UND_ERR_CONNECT_TIMEOUT' ||
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === 'ENOTFOUND' ||
        /fetch failed/i.test(String((error as any)?.message || ''));
      if (status === 429 || status === 500 || status === 503 || retryableNetwork) {
        return res.status(503).json({ error: 'AI model temporarily overloaded. Please retry in a few seconds.' });
      }
      res.status(500).json({ error: 'Failed to generate hypotheses. Check server logs.' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
