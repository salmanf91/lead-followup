import { config } from '../config/index.js';
import { query } from '../db/index.js';
import { ExcelConfig } from '../types/index.js';
import { encryptPassword, decryptPassword } from '../utils/passwordVault.js';
import { ISheetReader } from './googleSheetsService.js';

export const MICROSOFT_DELEGATED_SCOPES = 'offline_access User.Read Files.ReadWrite';

export function buildMicrosoftAuthUrl(params: {
  msTenantId: string;
  msClientId: string;
  redirectUri: string;
  state: string;
}): string {
  const qs = new URLSearchParams({
    client_id: params.msClientId.trim(),
    response_type: 'code',
    redirect_uri: params.redirectUri.trim(),
    response_mode: 'query',
    scope: MICROSOFT_DELEGATED_SCOPES,
    state: params.state,
    prompt: 'select_account',
  });
  return `https://login.microsoftonline.com/${encodeURIComponent(params.msTenantId.trim())}/oauth2/v2.0/authorize?${qs.toString()}`;
}

export async function exchangeMicrosoftAuthCode(params: {
  code: string;
  msTenantId: string;
  msClientId: string;
  msClientSecret: string;
  redirectUri: string;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  connectedEmail: string | null;
}> {
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(params.msTenantId.trim())}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    client_id: params.msClientId.trim(),
    client_secret: params.msClientSecret.trim(),
    code: params.code.trim(),
    redirect_uri: params.redirectUri.trim(),
    grant_type: 'authorization_code',
    scope: MICROSOFT_DELEGATED_SCOPES,
  });

  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || `Failed to exchange Microsoft authorization code (${res.status})`
    );
  }
  if (!data.refresh_token) {
    throw new Error(
      'Microsoft did not return a refresh token. Ensure "offline_access" permission is granted and consented.'
    );
  }

  let connectedEmail: string | null = null;
  try {
    const meRes = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName,displayName', {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    if (meRes.ok) {
      const me: any = await meRes.json().catch(() => ({}));
      connectedEmail = me.mail || me.userPrincipalName || me.displayName || null;
    }
  } catch {
    // Non-fatal if /me lookup fails
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: Number(data.expires_in || 3600),
    connectedEmail,
  };
}

interface ResolvedWorkbookHandle {
  driveId: string;
  itemId: string;
}

function escapeODataString(value: string): string {
  return encodeURIComponent(value.replace(/'/g, "''"));
}

export function encodeMicrosoftShareUrl(shareUrl: string): string {
  const base64 = Buffer.from(shareUrl.trim(), 'utf8')
    .toString('base64')
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `u!${base64}`;
}

export function parseA1SheetRange(rangeStr: string): { tabName: string; address: string } {
  const bangIdx = rangeStr.lastIndexOf('!');
  if (bangIdx === -1) {
    throw new Error(`Invalid sheet range format: "${rangeStr}"`);
  }
  let rawTab = rangeStr.slice(0, bangIdx).trim();
  if (rawTab.startsWith("'") && rawTab.endsWith("'") && rawTab.length >= 2) {
    rawTab = rawTab.slice(1, -1).replace(/''/g, "'");
  }
  const address = rangeStr.slice(bangIdx + 1).trim();
  return { tabName: rawTab, address };
}

function excelSerialToIsoDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 25000 || serial > 70000) {
    return null;
  }
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400_000);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export function normalizeGraphMatrix(textGrid?: any[][], valuesGrid?: any[][]): string[][] {
  const source = Array.isArray(textGrid) && textGrid.length > 0 ? textGrid : valuesGrid || [];
  if (!Array.isArray(source) || source.length === 0) return [];

  const matrix = source.map((row, rIdx) => {
    if (!Array.isArray(row)) return [];
    return row.map((cell, cIdx) => {
      const txtVal = cell !== undefined && cell !== null ? String(cell) : '';
      const rawVal = valuesGrid?.[rIdx]?.[cIdx];

      // Excel display text uses "###" when column width is narrow, or locale slash dates like "12/1/2026".
      // Prefer the unambiguous numeric Excel serial date from valuesGrid whenever present.
      if (
        typeof rawVal === 'number' &&
        (/^#+$/.test(txtVal.trim()) || /^\d{1,2}\/\d{1,2}\/\d{2,4}(\s|$)/.test(txtVal.trim()))
      ) {
        const isoDate = excelSerialToIsoDate(rawVal);
        if (isoDate) return isoDate;
      }

      if (txtVal !== '') return txtVal;
      return rawVal !== undefined && rawVal !== null ? String(rawVal) : '';
    });
  });

  // Graph returns [ [""] ] for completely empty worksheets
  if (matrix.length === 1 && matrix[0].every((c) => c === '')) {
    return [];
  }
  return matrix;
}

export class MicrosoftExcelService implements ISheetReader {
  private excelConfig: ExcelConfig;
  private dbTenantId?: string;
  private cachedToken: { token: string; expiresAt: number } | null = null;
  private resolvedHandle: ResolvedWorkbookHandle | null = null;

  constructor(excelConfig: ExcelConfig = {}, dbTenantId?: string) {
    this.excelConfig = excelConfig || {};
    this.dbTenantId = dbTenantId;
  }

  private resolveCredentials(): { tenantId: string; clientId: string; clientSecret: string } {
    const tenantId = (this.excelConfig.msTenantId || config.microsoft?.tenantId || '').trim();
    const clientId = (this.excelConfig.msClientId || config.microsoft?.clientId || '').trim();
    const decryptedSecret = this.excelConfig.msClientSecretEnc
      ? decryptPassword(this.excelConfig.msClientSecretEnc) || ''
      : '';
    const clientSecret = (decryptedSecret || config.microsoft?.clientSecret || '').trim();

    if (!tenantId || !clientId || !clientSecret) {
      throw new Error(
        'Microsoft Graph credentials not configured. Provide Microsoft Tenant ID, Client ID, and Client Secret in client settings or backend .env.'
      );
    }

    return { tenantId, clientId, clientSecret };
  }

  private resolveRefreshToken(): string {
    if (this.excelConfig.msRefreshTokenEnc) {
      const dec = decryptPassword(this.excelConfig.msRefreshTokenEnc);
      if (dec) return dec.trim();
    }
    return (config.microsoft?.refreshToken || '').trim();
  }

  private async getAccessToken(): Promise<string> {
    if (this.cachedToken && Date.now() < this.cachedToken.expiresAt - 60_000) {
      return this.cachedToken.token;
    }

    const { tenantId, clientId, clientSecret } = this.resolveCredentials();
    const refreshToken = this.resolveRefreshToken();
    const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;

    const body = refreshToken
      ? new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
          scope: MICROSOFT_DELEGATED_SCOPES,
        })
      : new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          scope: 'https://graph.microsoft.com/.default',
          grant_type: 'client_credentials',
        });

    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(
        data.error_description || data.error || `Failed to obtain Microsoft Graph token (${res.status})`
      );
    }

    // Persist rotated refresh token when Microsoft issues a new one
    if (refreshToken && data.refresh_token && data.refresh_token !== refreshToken) {
      const newEnc = encryptPassword(data.refresh_token);
      this.excelConfig.msRefreshTokenEnc = newEnc;
      if (this.dbTenantId) {
        await query(
          `UPDATE tenants
           SET excel_config = jsonb_set(COALESCE(excel_config, '{}'::jsonb), '{msRefreshTokenEnc}', to_jsonb($1::text))
           WHERE id = $2`,
          [newEnc, this.dbTenantId]
        ).catch(() => {});
      }
    }

    const expiresInSec = Number(data.expires_in || 3600);
    this.cachedToken = {
      token: data.access_token,
      expiresAt: Date.now() + expiresInSec * 1000,
    };
    return data.access_token;
  }

  private parseTargetConfig(target: string): ExcelConfig {
    if (target && target.trim().startsWith('{')) {
      try {
        return { ...this.excelConfig, ...JSON.parse(target) };
      } catch {
        // Ignore invalid JSON; treat as share URL / raw ID
      }
    }
    return this.excelConfig;
  }

  private async resolveWorkbookHandle(sheetTarget: string): Promise<ResolvedWorkbookHandle> {
    if (this.resolvedHandle) return this.resolvedHandle;

    const cfg = this.parseTargetConfig(sheetTarget);
    const token = await this.getAccessToken();

    if (cfg.driveId && cfg.itemId) {
      this.resolvedHandle = { driveId: cfg.driveId.trim(), itemId: cfg.itemId.trim() };
      return this.resolvedHandle;
    }

    const shareUrl =
      cfg.shareUrl?.trim() ||
      (/^https?:\/\//i.test(sheetTarget || '') ? sheetTarget.trim() : '');

    if (shareUrl) {
      const candidates = [shareUrl];
      const baseUrl = shareUrl.split('?')[0];
      if (baseUrl && baseUrl !== shareUrl) {
        candidates.push(baseUrl);
      }

      let lastErrMessage = '';
      let lastStatus = 0;

      for (const candidateUrl of candidates) {
        const encoded = encodeMicrosoftShareUrl(candidateUrl);
        const url = `https://graph.microsoft.com/v1.0/shares/${encoded}/driveItem?$select=id,parentReference,name`;
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data: any = await res.json().catch(() => ({}));
        if (res.ok && data.id && data.parentReference?.driveId) {
          this.resolvedHandle = {
            driveId: data.parentReference.driveId,
            itemId: data.id,
          };
          return this.resolvedHandle;
        }
        lastStatus = res.status;
        lastErrMessage = data.error?.message || '';
      }

      throw new Error(
        lastErrMessage
          ? `${lastErrMessage} — Paste a fresh SharePoint/OneDrive Copy Link or set Owner Email + File Path in Alternative settings.`
          : `Failed to resolve OneDrive/SharePoint workbook link (${lastStatus}). Verify permissions or paste a fresh Share Link.`
      );
    }

    if (cfg.userEmail && cfg.filePath) {
      const cleanPath = cfg.filePath.trim().replace(/^\/+/, '');
      const encodedPath = cleanPath
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cfg.userEmail.trim())}/drive/root:/${encodedPath}?$select=id,parentReference,name`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.id || !data.parentReference?.driveId) {
        throw new Error(
          data.error?.message || `Failed to resolve workbook at ${cfg.userEmail}:${cleanPath} (${res.status})`
        );
      }
      this.resolvedHandle = {
        driveId: data.parentReference.driveId,
        itemId: data.id,
      };
      return this.resolvedHandle;
    }

    throw new Error(
      'Microsoft Excel workbook source is not configured. Provide a OneDrive/SharePoint share URL, Owner Email + File Path, or Drive ID + Item ID.'
    );
  }

  async getSpreadsheetTabs(sheetId: string): Promise<string[]> {
    const token = await this.getAccessToken();
    const { driveId, itemId } = await this.resolveWorkbookHandle(sheetId);
    const url = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/workbook/worksheets?$select=id,name,visibility`;

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error?.message || `Failed to list Excel worksheets (${res.status})`);
    }

    const sheets: any[] = data.value || [];
    return sheets
      .filter((s) => s.visibility !== 'Hidden' && s.visibility !== 'VeryHidden')
      .map((s) => s.name)
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0);
  }

  async getSheetData(sheetId: string, tabName: string): Promise<string[][]> {
    const token = await this.getAccessToken();
    const { driveId, itemId } = await this.resolveWorkbookHandle(sheetId);
    const encodedTab = escapeODataString(tabName);
    const url = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/workbook/worksheets('${encodedTab}')/usedRange?$select=text,values`;

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error?.message || `Failed to fetch Excel worksheet "${tabName}" (${res.status})`);
    }

    return normalizeGraphMatrix(data.text, data.values);
  }

  async getSheetRange(sheetId: string, range: string): Promise<string[][]> {
    const token = await this.getAccessToken();
    const { driveId, itemId } = await this.resolveWorkbookHandle(sheetId);
    const { tabName, address } = parseA1SheetRange(range);
    const encodedTab = escapeODataString(tabName);
    const encodedAddr = escapeODataString(address);
    const url = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/workbook/worksheets('${encodedTab}')/range(address='${encodedAddr}')?$select=text,values`;

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error?.message || `Failed to fetch Excel range ${range} (${res.status})`);
    }

    return normalizeGraphMatrix(data.text, data.values);
  }

  async updateSheetCell(sheetId: string, range: string, value: string): Promise<void> {
    const token = await this.getAccessToken();
    const { driveId, itemId } = await this.resolveWorkbookHandle(sheetId);
    const { tabName, address } = parseA1SheetRange(range);
    const encodedTab = escapeODataString(tabName);
    const encodedAddr = escapeODataString(address);
    const url = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/workbook/worksheets('${encodedTab}')/range(address='${encodedAddr}')`;

    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: [[value]],
      }),
    });

    if (!res.ok) {
      const data: any = await res.json().catch(() => ({}));
      throw new Error(data.error?.message || `Failed to update Excel cell ${range} (${res.status})`);
    }
  }
}
