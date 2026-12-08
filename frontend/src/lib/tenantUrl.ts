const DEFAULT_ADMIN_SUBDOMAINS = ['admin', 'digitalgrowth'];

function getAdminSubdomainSet(): Set<string> {
  const configured = (process.env.NEXT_PUBLIC_ADMIN_SUBDOMAINS || DEFAULT_ADMIN_SUBDOMAINS.join(','))
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set(configured.length > 0 ? configured : ['admin']);
}

export function isAdminSlug(slug?: string | null): boolean {
  if (!slug) return false;
  return getAdminSubdomainSet().has(slug.trim().toLowerCase());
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
