const DEFAULT_ADMIN_HOSTS = ['digitalgrowth.chillipages.com'];

function getAdminHostsSet(): Set<string> {
  const configured = (process.env.NEXT_PUBLIC_ADMIN_HOSTS || DEFAULT_ADMIN_HOSTS.join(','))
    .split(',')
    .map((h) => h.trim().toLowerCase().replace(/^www\./, ''))
    .filter(Boolean);
  return new Set(configured);
}

export function isAdminSlug(slug?: string | null): boolean {
  if (!slug) return false;
  return slug.trim().toLowerCase() === 'admin';
}

export function resolveSlugFromHost(hostname: string): string | null {
  const lower = hostname.split(':')[0].trim().toLowerCase();
  if (
    !lower ||
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    /^(\d{1,3}\.){3}\d{1,3}$/.test(lower)
  ) {
    return null;
  }

  const adminHosts = getAdminHostsSet();
  const withoutWww = lower.replace(/^www\./, '');
  if (adminHosts.has(lower) || adminHosts.has(withoutWww)) {
    return 'admin';
  }

  const parts = lower.split('.');
  if (parts.length === 2 && parts[1] === 'localhost') {
    return parts[0];
  }
  if (parts.length >= 3) {
    return parts[0] === 'www' && parts.length >= 4 ? parts[1] : parts[0];
  }
  return null;
}

export function getPortalBaseDomain(hostname: string): string | null {
  const lower = hostname.split(':')[0].trim().toLowerCase();
  const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(lower);
  if (!lower || isIp || lower === 'localhost' || lower === '127.0.0.1') {
    return null;
  }

  // If currently on an exact Admin root host (e.g. digitalgrowth.chillipages.com),
  // tenant portals live directly under <slug>.digitalgrowth.chillipages.com
  const adminHosts = getAdminHostsSet();
  const withoutWww = lower.replace(/^www\./, '');
  if (adminHosts.has(lower) || adminHosts.has(withoutWww)) {
    return withoutWww;
  }

  const parts = lower.split('.');
  if (parts.length === 2 && parts[1] === 'localhost') {
    return 'localhost';
  }
  if (parts.length >= 3) {
    const startIdx = parts[0] === 'www' && parts.length >= 4 ? 2 : 1;
    return parts.slice(startIdx).join('.');
  }
  return null;
}

export function buildTenantPortalUrl(
  slug: string,
  hostInfo: { origin: string; protocol: string; hostname: string; port: string } | null
): string {
  const cleanSlug = slug.trim().toLowerCase();
  if (!hostInfo) return `/?tenant=${encodeURIComponent(cleanSlug)}`;
  const { protocol, hostname, port, origin } = hostInfo;
  const portSuffix = port ? `:${port}` : '';
  const baseDomain = getPortalBaseDomain(hostname);

  if (baseDomain) {
    return `${protocol}//${cleanSlug}.${baseDomain}${portSuffix}`;
  }

  return `${origin}/?tenant=${encodeURIComponent(cleanSlug)}`;
}
