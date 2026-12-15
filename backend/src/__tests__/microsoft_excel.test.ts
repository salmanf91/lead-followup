import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import {
  MicrosoftExcelService,
  encodeMicrosoftShareUrl,
  parseA1SheetRange,
  normalizeGraphMatrix,
  buildMicrosoftAuthUrl,
  exchangeMicrosoftAuthCode,
} from '../services/microsoftExcelService.js';
import { createApp } from '../app.js';
import { config } from '../config/index.js';
import { encryptPassword, decryptPassword } from '../utils/passwordVault.js';
import * as db from '../db/index.js';
import { syncTenant } from '../services/syncEngine.js';

vi.mock('../db/index.js', () => ({
  pool: { query: vi.fn(), on: vi.fn() },
  query: vi.fn(),
  withTransaction: vi.fn(),
  checkDbConnection: vi.fn().mockResolvedValue(true),
}));

vi.mock('../services/dashboardCache.js', () => ({
  invalidateTenantDashboardCache: vi.fn(),
  dashboardCache: { invalidate: vi.fn(), clear: vi.fn() },
  getDashboardCache: vi.fn().mockReturnValue(null),
  setDashboardCache: vi.fn(),
}));

describe('Microsoft Excel Live Sync Service & Engine', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('encodes SharePoint/OneDrive share links into Microsoft Graph u! token format', () => {
    const token = encodeMicrosoftShareUrl('https://contoso.sharepoint.com/:x:/s/Sales/AbCdEf');
    expect(token.startsWith('u!')).toBe(true);
    expect(token).not.toContain('+');
    expect(token).not.toContain('/');
    expect(token).not.toContain('=');
  });

  it('parses quoted worksheet A1 ranges accurately including doubled apostrophes', () => {
    expect(parseA1SheetRange("'Leads 2026'!A1:Z1")).toEqual({ tabName: 'Leads 2026', address: 'A1:Z1' });
    expect(parseA1SheetRange("'St. Mary''s'!F14")).toEqual({ tabName: "St. Mary's", address: 'F14' });
  });

  it('normalizes Graph usedRange text/value grids and omits completely blank sheets', () => {
    expect(normalizeGraphMatrix([['']], [['']])).toEqual([]);
    expect(
      normalizeGraphMatrix(
        [
          ['Date', 'Name', 'Phone'],
          ['02.12.2026', 'Amina', ''],
          ['12/01/2026', 'Zayd', ''],
          ['###', 'Sara', ''],
        ],
        [
          ['Date', 'Name', 'Phone'],
          [46358, 'Amina', 966501112233],
          [46357, 'Zayd', 966501112244],
          [46367, 'Sara', 966501112255],
        ]
      )
    ).toEqual([
      ['Date', 'Name', 'Phone'],
      ['02.12.2026', 'Amina', '966501112233'],
      ['2026-12-01', 'Zayd', '966501112244'],
      ['2026-12-11', 'Sara', '966501112255'],
    ]);
  });

  it('authenticates via Graph OAuth2, resolves Share URL, discovers visible tabs, reads & updates cells', async () => {
    const fetchMock = vi.fn()
      // 1. OAuth2 token
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'ms-graph-token', expires_in: 3600 }),
      } as any)
      // 2. Resolve share URL
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'item-123', parentReference: { driveId: 'drive-999' } }),
      } as any)
      // 3. List worksheets
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          value: [
            { id: '1', name: 'Meta Ads', visibility: 'Visible' },
            { id: '2', name: 'HiddenConfig', visibility: 'Hidden' },
          ],
        }),
      } as any)
      // 4. Fetch sheet data
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          text: [
            ['Date', 'Name', 'Phone'],
            ['02.12.2026', 'Tariq', '0501234567'],
          ],
          values: [
            ['Date', 'Name', 'Phone'],
            [46358, 'Tariq', 501234567],
          ],
        }),
      } as any)
      // 5. Patch cell update
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      } as any);

    global.fetch = fetchMock;

    const svc = new MicrosoftExcelService({
      shareUrl: 'https://contoso.sharepoint.com/:x:/s/Sales/MockLink',
      msTenantId: 'tenant-guid',
      msClientId: 'client-guid',
      msClientSecretEnc: encryptPassword('secret-value'),
    });

    const tabs = await svc.getSpreadsheetTabs('mock');
    expect(tabs).toEqual(['Meta Ads']);

    const rows = await svc.getSheetData('mock', 'Meta Ads');
    expect(rows).toEqual([
      ['Date', 'Name', 'Phone'],
      ['02.12.2026', 'Tariq', '0501234567'],
    ]);

    await svc.updateSheetCell('mock', "'Meta Ads'!D2", 'Called today');
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.calls[4][0]).toContain("worksheets('Meta%20Ads')/range(address='D2')");
    expect(fetchMock.mock.calls[4][1].method).toBe('PATCH');
  });

  it('syncTenant supports MICROSOFT_EXCEL data mode with injected reader', async () => {
    vi.mocked(db.query)
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'tenant-ms-1',
            name: 'Excel Client',
            status: 'ACTIVE',
            data_mode: 'MICROSOFT_EXCEL',
            excel_config: { shareUrl: 'https://contoso.sharepoint.com/:x:/s/Leads' },
            keyword_rules: {},
          },
        ],
      } as any)
      .mockResolvedValueOnce({ rows: [{ id: 'camp-excel-1' }] } as any) // upsert campaign
      .mockResolvedValueOnce({ rows: [] } as any) // dup check
      .mockResolvedValueOnce({ rows: [] } as any) // existing lead check
      .mockResolvedValueOnce({ rows: [{ id: 'lead-excel-1' }] } as any) // insert lead
      .mockResolvedValueOnce({ rows: [] } as any) // delete stale hashes
      .mockResolvedValueOnce({ rows: [] } as any); // update last_synced_at

    const mockReader = {
      getSpreadsheetTabs: vi.fn().mockResolvedValue(['LinkedIn']),
      getSheetData: vi.fn().mockResolvedValue([
        ['Date', 'Name', 'Phone'],
        ['02.12.2026', 'Nadia', '0509988776'],
      ]),
    };

    const res = await syncTenant('tenant-ms-1', mockReader);
    expect(res.success).toBe(true);
    expect(res.leadsProcessed).toBe(1);
    expect(mockReader.getSpreadsheetTabs).toHaveBeenCalledTimes(1);
  });

  it('buildMicrosoftAuthUrl constructs delegated OAuth authorize URL and exchangeMicrosoftAuthCode resolves email', async () => {
    const authUrl = buildMicrosoftAuthUrl({
      msTenantId: 'tenant-123',
      msClientId: 'client-456',
      redirectUri: 'https://yis-lead-dashboard.vercel.app/api/ms-callback',
      state: 'signed-state-token',
    });

    const parsed = new URL(authUrl);
    expect(parsed.origin).toBe('https://login.microsoftonline.com');
    expect(parsed.pathname).toBe('/tenant-123/oauth2/v2.0/authorize');
    expect(parsed.searchParams.get('client_id')).toBe('client-456');
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('redirect_uri')).toBe('https://yis-lead-dashboard.vercel.app/api/ms-callback');
    expect(parsed.searchParams.get('scope')).toContain('offline_access');
    expect(parsed.searchParams.get('scope')).toContain('Files.ReadWrite');
    expect(parsed.searchParams.get('scope')).toContain('User.Read');
    expect(parsed.searchParams.get('state')).toBe('signed-state-token');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'delegated-access-tok',
          refresh_token: 'delegated-refresh-tok',
          expires_in: 3600,
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          mail: 'operations@chillipages.com',
          userPrincipalName: 'operations@chillipages.com',
        }),
      } as any);
    global.fetch = fetchMock;

    const exchanged = await exchangeMicrosoftAuthCode({
      code: 'auth-code-xyz',
      msTenantId: 'tenant-123',
      msClientId: 'client-456',
      msClientSecret: 'secret-789',
      redirectUri: 'https://yis-lead-dashboard.vercel.app/api/ms-callback',
    });

    expect(exchanged.accessToken).toBe('delegated-access-tok');
    expect(exchanged.refreshToken).toBe('delegated-refresh-tok');
    expect(exchanged.connectedEmail).toBe('operations@chillipages.com');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1].body.toString()).toContain('grant_type=authorization_code');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName,displayName'
    );
  });

  it('MicrosoftExcelService uses refresh_token grant when msRefreshTokenEnc is set and persists rotated refresh_token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'new-access-tok',
          refresh_token: 'rotated-refresh-tok',
          expires_in: 3600,
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          parentReference: { driveId: 'drv-2' },
          id: 'itm-2',
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          value: [{ name: 'Sheet1' }],
        }),
      } as any);
    global.fetch = fetchMock;

    vi.mocked(db.query).mockResolvedValueOnce({ rows: [] } as any);

    const svc = new MicrosoftExcelService(
      {
        shareUrl: 'https://contoso-my.sharepoint.com/:x:/p/operations/mock',
        msTenantId: 'tenant-guid',
        msClientId: 'client-guid',
        msClientSecretEnc: encryptPassword('secret-value'),
        msRefreshTokenEnc: encryptPassword('initial-refresh-tok'),
      },
      'tenant-db-1'
    );

    const tabs = await svc.getSpreadsheetTabs('mock');
    expect(tabs).toEqual(['Sheet1']);

    const tokenReqBody = fetchMock.mock.calls[0][1].body.toString();
    expect(tokenReqBody).toContain('grant_type=refresh_token');
    expect(tokenReqBody).toContain('refresh_token=initial-refresh-tok');

    // Rotated refresh token saved atomically into tenants table via jsonb_set
    expect(vi.mocked(db.query)).toHaveBeenCalledTimes(1);
    const updateCall = vi.mocked(db.query).mock.calls[0];
    expect(updateCall[0]).toContain('UPDATE tenants');
    expect(updateCall[0]).toContain('msRefreshTokenEnc');
    expect(decryptPassword(updateCall[1]![0] as string)).toBe('rotated-refresh-tok');
    expect(updateCall[1]![1]).toBe('tenant-db-1');
  });

  it('GET /api/ms-callback validates state and stores encrypted refresh token; super-admin endpoints build auth URL & exchange manual code', async () => {
    const app = createApp();
    const superAdminToken = jwt.sign(
      {
        userId: 'super-admin-uuid',
        email: 'admin@platform.com',
        role: 'SUPER_ADMIN',
        tenantId: null,
        name: 'Super Administrator',
      },
      config.jwt.secret
    );

    // 1. Invalid state rejected
    const badRes = await request(app).get('/api/ms-callback?code=abc&state=not-a-jwt');
    expect(badRes.status).toBe(400);
    expect(badRes.text).toContain('Expired or Invalid State');

    // 2. Super admin GET /auth-url
    vi.mocked(db.query).mockResolvedValueOnce({
      rows: [
        {
          id: 'tenant-uuid-1',
          excel_config: {
            shareUrl: 'https://contoso-my.sharepoint.com/:x:/p/operations/test',
            msTenantId: 'ms-tenant-guid-1',
            msClientId: 'ms-client-guid-1',
            msClientSecretEnc: encryptPassword('mock-secret'),
            msRedirectUri: 'https://example-dashboard.vercel.app/api/ms-callback',
          },
        },
      ],
    } as any);

    const authUrlRes = await request(app)
      .get('/api/super-admin/tenants/tenant-uuid-1/microsoft/auth-url')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(authUrlRes.status).toBe(200);
    expect(authUrlRes.body.authUrl).toContain('https://login.microsoftonline.com/ms-tenant-guid-1/oauth2/v2.0/authorize');
    expect(authUrlRes.body.redirectUri).toBe('https://example-dashboard.vercel.app/api/ms-callback');

    // 3. Valid GET /api/ms-callback saves encrypted token
    const validState = jwt.sign(
      {
        purpose: 'ms_oauth',
        tenantId: 'tenant-uuid-1',
        redirectUri: 'https://example-dashboard.vercel.app/api/ms-callback',
      },
      config.jwt.secret,
      { expiresIn: '15m' }
    );

    vi.mocked(db.query)
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'tenant-uuid-1',
            name: 'Demo School',
            excel_config: {
              shareUrl: 'https://contoso-my.sharepoint.com/:x:/p/operations/test',
              msTenantId: 'ms-tenant-guid-1',
              msClientId: 'ms-client-guid-1',
              msClientSecretEnc: encryptPassword('mock-secret'),
            },
          },
        ],
      } as any)
      .mockResolvedValueOnce({ rows: [] } as any);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'cb-access-tok',
          refresh_token: 'cb-refresh-tok',
          expires_in: 3600,
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          mail: 'operations@contoso.com',
        }),
      } as any);
    global.fetch = fetchMock;

    const cbRes = await request(app).get(`/api/ms-callback?code=oauth-code-123&state=${encodeURIComponent(validState)}`);
    expect(cbRes.status).toBe(200);
    expect(cbRes.text).toContain('MS_OAUTH_SUCCESS');
    expect(cbRes.text).toContain('operations@contoso.com');

    const cbSaveCall = vi.mocked(db.query).mock.calls[2];
    expect(cbSaveCall[0]).toContain('UPDATE tenants SET excel_config');
    const savedFromCb = JSON.parse(cbSaveCall[1]![0] as string);
    expect(decryptPassword(savedFromCb.msRefreshTokenEnc)).toBe('cb-refresh-tok');
    expect(savedFromCb.connectedEmail).toBe('operations@contoso.com');

    // 4. POST /exchange-code accepts full pasted callback URL
    vi.mocked(db.query)
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'tenant-uuid-1',
            excel_config: {
              shareUrl: 'https://contoso-my.sharepoint.com/:x:/p/operations/test',
              msTenantId: 'ms-tenant-guid-1',
              msClientId: 'ms-client-guid-1',
              msClientSecretEnc: encryptPassword('mock-secret'),
              msRedirectUri: 'https://example-dashboard.vercel.app/api/ms-callback',
            },
          },
        ],
      } as any)
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'tenant-uuid-1',
            name: 'Demo School',
            slug: 'demo-school',
            excel_config: {
              shareUrl: 'https://contoso-my.sharepoint.com/:x:/p/operations/test',
              msTenantId: 'ms-tenant-guid-1',
              msClientId: 'ms-client-guid-1',
              msClientSecretEnc: encryptPassword('mock-secret'),
              msRedirectUri: 'https://example-dashboard.vercel.app/api/ms-callback',
              msRefreshTokenEnc: encryptPassword('manual-refresh-tok'),
              connectedEmail: 'admin@contoso.com',
            },
          },
        ],
      } as any);

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'manual-access-tok',
          refresh_token: 'manual-refresh-tok',
          expires_in: 3600,
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          userPrincipalName: 'admin@contoso.com',
        }),
      } as any);

    const exchangeRes = await request(app)
      .post('/api/super-admin/tenants/tenant-uuid-1/microsoft/exchange-code')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        codeOrUrl: 'https://example-dashboard.vercel.app/api/ms-callback?code=manual-code-999&state=xyz',
      });

    expect(exchangeRes.status).toBe(200);
    expect(exchangeRes.body.success).toBe(true);
    expect(exchangeRes.body.connectedEmail).toBe('admin@contoso.com');
    expect(exchangeRes.body.tenant.excel_config.hasRefreshToken).toBe(true);
    expect(exchangeRes.body.tenant.excel_config.msRefreshTokenEnc).toBeUndefined();
  });
});
