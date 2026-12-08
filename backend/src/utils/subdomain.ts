import { Request } from 'express';

const DEFAULT_ADMIN_HOSTS = ['digitalgrowth.chillipages.com'];

function getAdminHostsSet(): Set<string> {
  const configured = (process.env.ADMIN_HOSTS || DEFAULT_ADMIN_HOSTS.join(','))
    .split(',')
    .map((h) => h.trim().toLowerCase().replace(/^www\./, ''))
    .filter(Boolean);
  return new Set(configured);
}

export function isAdminSlug(slug?: string | null): boolean {
  if (!slug) return false;
  return slug.trim().toLowerCase() === 'admin';
}

function extractSlugFromHostname(rawHost: string): string | null {
  const hostname = rawHost.split(':')[0].trim().toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)
  ) {
    return null;
  }

  const adminHosts = getAdminHostsSet();
  const withoutWww = hostname.replace(/^www\./, '');
  if (adminHosts.has(hostname) || adminHosts.has(withoutWww)) {
    return 'admin';
  }

  const parts = hostname.split('.');

  // e.g. "admin.localhost" -> parts: ["admin", "localhost"]
  if (parts.length === 2 && parts[1] === 'localhost') {
    return parts[0];
  }

  // e.g. "nis.digitalgrowth.chillipages.com" -> "nis", "yis.platform.com" -> "yis"
  if (parts.length >= 3) {
    if (parts[0] === 'www' && parts.length >= 4) {
      return parts[1];
    }
    return parts[0];
  }

  return null;
}

/**
 * Extracts subdomain / tenant slug from the request.
 * Priority:
 * 1. X-Tenant-Slug header (useful for API clients, testing, development)
 * 2. X-Forwarded-Host header
 * 3. Query parameter ?subdomain= or ?tenant= (development convenience)
 * 4. Host header (e.g., "digitalgrowth.chillipages.com" -> "digitalgrowth", "yis.chillipages.com" -> "yis")
 */
export function extractTenantSlug(req: Request): string | null {
  // 1. Explicit header override
  const headerSlug = req.headers['x-tenant-slug'];
  if (typeof headerSlug === 'string' && headerSlug.trim()) {
    return headerSlug.trim().toLowerCase();
  }

  // 2. X-Forwarded-Host header
  const fwdHost = req.headers['x-forwarded-host'];
  if (typeof fwdHost === 'string' && fwdHost.trim()) {
    const firstForwarded = fwdHost.split(',')[0].trim();
    const fwdSlug = extractSlugFromHostname(firstForwarded);
    if (fwdSlug) return fwdSlug;
  }

  // 3. Query param (dev/test fallback)
  if (req.query.subdomain && typeof req.query.subdomain === 'string') {
    return req.query.subdomain.trim().toLowerCase();
  }
  if (req.query.tenant && typeof req.query.tenant === 'string') {
    return req.query.tenant.trim().toLowerCase();
  }

  // 4. Host header
  const host = req.headers.host;
  if (!host) return null;

  return extractSlugFromHostname(host);
}

