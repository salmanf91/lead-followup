import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  MicrosoftExcelService,
  encodeMicrosoftShareUrl,
  parseA1SheetRange,
  normalizeGraphMatrix,
} from '../services/microsoftExcelService.js';
import { encryptPassword } from '../utils/passwordVault.js';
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
        ],
        [
          ['Date', 'Name', 'Phone'],
          [46358, 'Amina', 966501112233],
        ]
      )
    ).toEqual([
      ['Date', 'Name', 'Phone'],
      ['02.12.2026', 'Amina', '966501112233'],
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
});
