function normalizeCoordinatorUrl(value: string, defaultPort: number): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`);
  } catch {
    return null;
  }

  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !url.hostname ||
    url.username ||
    url.password ||
    ['localhost', '127.0.0.1', '::1'].includes(url.hostname.toLowerCase())
  ) {
    return null;
  }

  const gatewayPorts: Record<string, string> = {
    '192.168.43.1': '2001',
    '172.20.10.1': '2006',
    '192.168.137.1': '2024',
  };
  if (gatewayPorts[url.hostname] === url.port) return null;
  if (!url.port) url.port = String(defaultPort);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  return url.origin;
}

export function getPairingCoordinatorUrls(
  lanUrls: string[] | undefined,
  defaultPort: number,
  fallbackHost?: string,
  pageOrigin?: string,
): string[] {
  const urls = new Set<string>();
  for (const candidate of [
    ...(lanUrls || []),
    fallbackHost || '',
    pageOrigin || '',
  ]) {
    const normalized = normalizeCoordinatorUrl(candidate, defaultPort);
    if (normalized) urls.add(normalized);
  }
  return Array.from(urls).slice(0, 6);
}

export function buildPairingQrUrl(serverUrls: string[], pairCode: string): string {
  const query = new URLSearchParams();
  for (const serverUrl of serverUrls) query.append('server', serverUrl);
  query.set('code', pairCode);
  return `sagesend://pair?${query.toString()}`;
}
