export type GscStatus = {
  configured: boolean;
  connected: boolean;
  selectedProperty: string | null;
};

export type GscProperty = {
  siteUrl: string;
  permissionLevel?: string;
};

export async function getGscStatus(): Promise<GscStatus> {
  const response = await fetch('/api/gsc/status');
  if (!response.ok) throw new Error('Failed to load GSC status');
  return response.json();
}

export async function getGscAuthUrl(returnTo: string): Promise<string> {
  const response = await fetch(`/api/gsc/auth-url?returnTo=${encodeURIComponent(returnTo)}`);
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to start GSC auth');
  }
  const data = await response.json();
  return data.url;
}

export async function getGscProperties(): Promise<GscProperty[]> {
  const response = await fetch('/api/gsc/properties');
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to load GSC properties');
  }
  const data = await response.json();
  return data.properties || [];
}

export async function selectGscProperty(siteUrl: string): Promise<void> {
  const response = await fetch('/api/gsc/select-property', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteUrl }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to save property');
  }
}

export async function importGscData(siteUrl?: string): Promise<{ rawData: string }> {
  const response = await fetch('/api/gsc/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(siteUrl ? { siteUrl } : {}),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to import GSC data');
  }
  return response.json();
}

