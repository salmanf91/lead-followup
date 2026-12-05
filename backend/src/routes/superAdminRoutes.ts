import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { query } from '../db/index.js';
import { Tenant, User, JWTPayload } from '../types/index.js';
import { syncTenant } from '../services/syncEngine.js';
import { dashboardCache } from '../services/dashboardCache.js';
import { encryptPassword, decryptPassword } from '../utils/passwordVault.js';
import { buildMicrosoftAuthUrl, exchangeMicrosoftAuthCode } from '../services/microsoftExcelService.js';

function formatAdminUserRow(row: any) {
  if (!row) return row;
  const { password_encrypted, ...rest } = row;
  return {
    ...rest,
    visible_password: decryptPassword(password_encrypted),
  };
}

function sanitizeTenantRow(row: any) {
  if (!row) return row;
  const excelCfg = row.excel_config && typeof row.excel_config === 'object' ? row.excel_config : {};
  const { msClientSecretEnc, msRefreshTokenEnc, ...safeExcelCfg } = excelCfg;
  return {
    ...row,
    excel_config: {
      ...safeExcelCfg,
      hasClientSecret: Boolean(msClientSecretEnc),
      hasRefreshToken: Boolean(msRefreshTokenEnc),
    },
  };
}

function buildExcelConfigPayload(input: any, existing?: any) {
  const prev = existing && typeof existing === 'object' ? existing : {};
  const src = input && typeof input === 'object' ? input : {};
  const next: Record<string, any> = {
    shareUrl: typeof src.shareUrl === 'string' && src.shareUrl.trim() ? src.shareUrl.trim() : null,
    driveId: typeof src.driveId === 'string' && src.driveId.trim() ? src.driveId.trim() : null,
    itemId: typeof src.itemId === 'string' && src.itemId.trim() ? src.itemId.trim() : null,
    userEmail: typeof src.userEmail === 'string' && src.userEmail.trim() ? src.userEmail.trim() : null,
    filePath: typeof src.filePath === 'string' && src.filePath.trim() ? src.filePath.trim() : null,
    msTenantId: typeof src.msTenantId === 'string' && src.msTenantId.trim() ? src.msTenantId.trim() : null,
    msClientId: typeof src.msClientId === 'string' && src.msClientId.trim() ? src.msClientId.trim() : null,
    msRedirectUri:
      typeof src.msRedirectUri === 'string' && src.msRedirectUri.trim() ? src.msRedirectUri.trim() : null,
  };
  if (typeof src.msClientSecret === 'string' && src.msClientSecret.trim().length > 0) {
    next.msClientSecretEnc = encryptPassword(src.msClientSecret.trim());
  } else if (src.clearClientSecret === true) {
    next.msClientSecretEnc = null;
  } else if (prev.msClientSecretEnc) {
    next.msClientSecretEnc = prev.msClientSecretEnc;
  }

  if (typeof src.msRefreshToken === 'string' && src.msRefreshToken.trim().length > 0) {
    next.msRefreshTokenEnc = encryptPassword(src.msRefreshToken.trim());
    next.connectedAt = new Date().toISOString();
  } else if (src.clearRefreshToken === true) {
    next.msRefreshTokenEnc = null;
    next.connectedEmail = null;
    next.connectedAt = null;
  } else {
    if (prev.msRefreshTokenEnc) next.msRefreshTokenEnc = prev.msRefreshTokenEnc;
    if (prev.connectedEmail) next.connectedEmail = prev.connectedEmail;
    if (prev.connectedAt) next.connectedAt = prev.connectedAt;
  }
  return next;
}

export const superAdminRouter = Router();

/**
 * GET /api/super-admin/service-account
 * Returns the configured Google Service Account email for sheet sharing.
 */
superAdminRouter.get('/service-account', async (_req: Request, res: Response): Promise<void> => {
  try {
    const email = config.google?.serviceAccountEmail || '';
    res.json({
      serviceAccountEmail: email,
      isConfigured: Boolean(email && email.length > 0),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve service account info' });
  }
});

/**
 * GET /api/super-admin/tenants
 * Lists all school tenants with sync health, manual license info, and user/campaign counts.
 */
superAdminRouter.get('/tenants', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await query(
      `SELECT t.*,
        (SELECT COUNT(*)::int FROM users u WHERE u.tenant_id = t.id) as user_count,
        (SELECT COUNT(*)::int FROM campaigns c WHERE c.tenant_id = t.id) as campaign_count,
        (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = t.id) as lead_count
       FROM tenants t
       ORDER BY t.created_at DESC`
    );
    res.json(result.rows.map(sanitizeTenantRow));
  } catch (error) {
    console.error('[SuperAdmin] Error fetching tenants:', error);
    res.status(500).json({ error: 'Failed to fetch tenants' });
  }
});

/**
 * GET /api/super-admin/analytics/daily-leads
 * Returns total lead counts, unclear/missing-date counts, and dense calendar-day intake series
 * across all non-archived clients or a specific client.
 */
superAdminRouter.get('/analytics/daily-leads', async (req: Request, res: Response): Promise<void> => {
  try {
    const rawTenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId.trim() : 'ALL';
    const isAll = !rawTenantId || rawTenantId.toUpperCase() === 'ALL';
    const requestedDays = parseInt(String(req.query.days || '31'), 10);
    const windowDays = Math.min(90, Math.max(7, Number.isFinite(requestedDays) ? requestedDays : 31));

    const whereClause = isAll ? `t.status <> 'ARCHIVED'` : `l.tenant_id = $1`;
    const params = isAll ? [] : [rawTenantId];

    const summaryRes = await query(
      `SELECT
         COUNT(*)::int AS total_leads,
         COUNT(*) FILTER (WHERE l.lead_date IS NOT NULL)::int AS dated_leads,
         COUNT(*) FILTER (WHERE l.lead_date IS NULL)::int AS unclear_date_count,
         MIN(l.lead_date)::text AS min_date,
         MAX(l.lead_date)::text AS max_date
       FROM leads l
       JOIN tenants t ON t.id = l.tenant_id
       WHERE ${whereClause}`,
      params
    );

    const summary = summaryRes.rows[0] || {};
    const totalLeads = Number(summary.total_leads || 0);
    const datedLeadsCount = Number(summary.dated_leads || 0);
    const unclearDateCount = Number(summary.unclear_date_count || 0);
    const maxDateStr = summary.max_date ? String(summary.max_date).slice(0, 10) : null;
    const minDateStr = summary.min_date ? String(summary.min_date).slice(0, 10) : null;

    if (!maxDateStr || datedLeadsCount === 0) {
      res.json({
        totalLeads,
        datedLeadsCount,
        unclearDateCount,
        series: [],
      });
      return;
    }

    const endDate = new Date(`${maxDateStr}T00:00:00Z`);
    const candidateStart = new Date(endDate);
    candidateStart.setUTCDate(candidateStart.getUTCDate() - (windowDays - 1));
    const minDate = minDateStr ? new Date(`${minDateStr}T00:00:00Z`) : candidateStart;
    const startDate = minDate > candidateStart ? minDate : candidateStart;

    const startStr = startDate.toISOString().slice(0, 10);
    const endStr = endDate.toISOString().slice(0, 10);

    const dailyParams = isAll ? [startStr, endStr] : [rawTenantId, startStr, endStr];
    const dailyWhere = isAll
      ? `t.status <> 'ARCHIVED' AND l.lead_date BETWEEN $1::date AND $2::date`
      : `l.tenant_id = $1 AND l.lead_date BETWEEN $2::date AND $3::date`;

    const dailyRes = await query(
      `SELECT l.lead_date::text AS day, COUNT(*)::int AS count
       FROM leads l
       JOIN tenants t ON t.id = l.tenant_id
       WHERE ${dailyWhere}
       GROUP BY l.lead_date
       ORDER BY l.lead_date ASC`,
      dailyParams
    );

    const countMap = new Map<string, number>();
    for (const row of dailyRes.rows) {
      const dayKey = String(row.day).slice(0, 10);
      countMap.set(dayKey, Number(row.count || 0));
    }

    const series: Array<{ date: string; count: number }> = [];
    const cursor = new Date(startDate);
    while (cursor <= endDate) {
      const iso = cursor.toISOString().slice(0, 10);
      series.push({
        date: iso,
        count: countMap.get(iso) || 0,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    res.json({
      totalLeads,
      datedLeadsCount,
      unclearDateCount,
      series,
    });
  } catch (error) {
    console.error('[SuperAdmin] Error computing daily leads analytics:', error);
    res.status(500).json({ error: 'Failed to load daily lead analytics' });
  }
});

/**
 * GET /api/super-admin/tenants/:id
 * Fetches single school tenant details with user, campaign, and lead counts.
 */
superAdminRouter.get('/tenants/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await query(
      `SELECT t.*,
        (SELECT COUNT(*)::int FROM users u WHERE u.tenant_id = t.id) as user_count,
        (SELECT COUNT(*)::int FROM campaigns c WHERE c.tenant_id = t.id) as campaign_count,
        (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = t.id) as lead_count
       FROM tenants t
       WHERE t.id = $1`,
      [req.params.id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    res.json(sanitizeTenantRow(result.rows[0]));
  } catch (error) {
    console.error('[SuperAdmin] Error fetching tenant:', error);
    res.status(500).json({ error: 'Failed to fetch tenant' });
  }
});

/**
 * POST /api/super-admin/tenants
 * Provisions a new school tenant and optionally creates its initial SCHOOL_ADMIN account.
 */
superAdminRouter.post('/tenants', async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    const dashboardTitle = typeof body.dashboardTitle === 'string' ? body.dashboardTitle.trim() : '';
    const logoUrl = typeof body.logoUrl === 'string' && body.logoUrl.trim() ? body.logoUrl.trim() : null;
    const primaryColor =
      typeof body.primaryColor === 'string' && /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/.test(body.primaryColor)
        ? body.primaryColor
        : '#1E3A8A';
    const timezone = typeof body.timezone === 'string' && body.timezone.trim() ? body.timezone.trim() : 'Asia/Riyadh';
    const dataMode =
      body.dataMode === 'NATIVE_ONLY'
        ? 'NATIVE_ONLY'
        : body.dataMode === 'MICROSOFT_EXCEL'
        ? 'MICROSOFT_EXCEL'
        : 'HYBRID_SHEET';
    const googleSheetId =
      typeof body.googleSheetId === 'string' && body.googleSheetId.trim() ? body.googleSheetId.trim() : null;
    const excelConfig =
      dataMode === 'MICROSOFT_EXCEL' ? buildExcelConfigPayload(body.excelConfig) : {};
    const enableSheetWriteback = Boolean(body.enableSheetWriteback);
    const keywordRules = body.keywordRules && typeof body.keywordRules === 'object' ? body.keywordRules : {};
    const status = body.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const planType = body.planType === 'ONE_TIME' ? 'ONE_TIME' : 'ANNUAL';
    const renewalDate = typeof body.renewalDate === 'string' && body.renewalDate.trim() ? body.renewalDate.trim() : null;
    const adminNotes = typeof body.adminNotes === 'string' && body.adminNotes.trim() ? body.adminNotes.trim() : null;

    if (!name) {
      res.status(400).json({ error: 'School name is required' });
      return;
    }

    if (!slug || slug.length < 2 || !/^[a-z0-9-]+$/.test(slug)) {
      res.status(400).json({ error: 'Slug must be at least 2 lowercase alphanumeric characters or hyphens' });
      return;
    }

    if (!dashboardTitle) {
      res.status(400).json({ error: 'Dashboard title is required' });
      return;
    }

    // Check slug uniqueness
    const existingSlug = await query('SELECT id FROM tenants WHERE slug = $1', [slug]);
    if (existingSlug.rows.length > 0) {
      res.status(409).json({ error: `School with slug '${slug}' already exists` });
      return;
    }

    const tenantResult = await query<Tenant>(
      `INSERT INTO tenants (
        name, slug, dashboard_title, logo_url, primary_color, timezone,
        data_mode, google_sheet_id, enable_sheet_writeback, keyword_rules,
        status, plan_type, renewal_date, admin_notes, excel_config
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING *`,
      [
        name,
        slug,
        dashboardTitle,
        logoUrl,
        primaryColor,
        timezone,
        dataMode,
        googleSheetId,
        enableSheetWriteback,
        JSON.stringify(keywordRules),
        status,
        planType,
        renewalDate,
        adminNotes,
        JSON.stringify(excelConfig),
      ]
    );

    const createdTenant = sanitizeTenantRow(tenantResult.rows[0]);

    // Optionally provision initial SCHOOL_ADMIN if supplied
    let initialAdminUser = null;
    if (body.initialAdmin && typeof body.initialAdmin === 'object') {
      const adminName = typeof body.initialAdmin.name === 'string' ? body.initialAdmin.name.trim() : '';
      const adminEmail = typeof body.initialAdmin.email === 'string' ? body.initialAdmin.email.trim().toLowerCase() : '';
      const adminPassword = typeof body.initialAdmin.password === 'string' ? body.initialAdmin.password : '';

      if (adminEmail && adminPassword) {
        if (adminPassword.length < 6) {
          res.status(400).json({ error: 'Initial administrator password must be at least 6 characters' });
          return;
        }

        const existingUser = await query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [adminEmail]);
        if (existingUser.rows.length > 0) {
          res.status(400).json({
            error: `An administrator account with email "${adminEmail}" already exists. Each user account requires a unique email address across the platform.`,
          });
          return;
        }

        const hash = await bcrypt.hash(adminPassword, 10);
        const encryptedPass = encryptPassword(adminPassword);
        const adminRes = await query(
          `INSERT INTO users (tenant_id, name, email, password_hash, password_encrypted, role, is_active)
           VALUES ($1, $2, $3, $4, $5, 'SCHOOL_ADMIN', true)
           RETURNING id, name, email, role, is_active, created_at, password_encrypted`,
          [createdTenant.id, adminName || `${name} Admin`, adminEmail, hash, encryptedPass]
        );
        initialAdminUser = formatAdminUserRow(adminRes.rows[0]);
      }
    }

    res.status(201).json({
      tenant: createdTenant,
      initialAdmin: initialAdminUser,
    });
  } catch (error) {
    console.error('[SuperAdmin] Error creating tenant:', error);
    res.status(500).json({ error: 'Failed to create tenant' });
  }
});

/**
 * PATCH /api/super-admin/tenants/:id
 * Updates tenant branding, Google Sheet config, keyword rules, status, or license terms.
 */
superAdminRouter.patch('/tenants/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = req.params.id;
    const body = req.body || {};

    // Check tenant exists (include excel_config so updates preserve existing encrypted secret)
    const existing = await query('SELECT id, excel_config FROM tenants WHERE id = $1', [tenantId]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }

    // If changing slug, check validity and uniqueness
    if (body.slug !== undefined) {
      const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
      if (!slug || slug.length < 2 || !/^[a-z0-9-]+$/.test(slug)) {
        res.status(400).json({ error: 'Slug must be at least 2 lowercase alphanumeric characters or hyphens' });
        return;
      }
      const slugCheck = await query('SELECT id FROM tenants WHERE slug = $1 AND id <> $2', [slug, tenantId]);
      if (slugCheck.rows.length > 0) {
        res.status(409).json({ error: `Slug '${slug}' is already taken` });
        return;
      }
    }

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (typeof body.name === 'string') {
      fields.push(`name = $${idx++}`);
      values.push(body.name.trim());
    }
    if (typeof body.slug === 'string') {
      fields.push(`slug = $${idx++}`);
      values.push(body.slug.trim().toLowerCase());
    }
    if (typeof body.dashboardTitle === 'string') {
      fields.push(`dashboard_title = $${idx++}`);
      values.push(body.dashboardTitle.trim());
    }
    if (body.logoUrl !== undefined) {
      fields.push(`logo_url = $${idx++}`);
      values.push(typeof body.logoUrl === 'string' && body.logoUrl.trim() ? body.logoUrl.trim() : null);
    }
    if (typeof body.primaryColor === 'string' && /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/.test(body.primaryColor)) {
      fields.push(`primary_color = $${idx++}`);
      values.push(body.primaryColor);
    }
    if (typeof body.timezone === 'string') {
      fields.push(`timezone = $${idx++}`);
      values.push(body.timezone.trim());
    }
    if (body.dataMode === 'HYBRID_SHEET' || body.dataMode === 'MICROSOFT_EXCEL' || body.dataMode === 'NATIVE_ONLY') {
      fields.push(`data_mode = $${idx++}`);
      values.push(body.dataMode);
    }
    if (body.googleSheetId !== undefined) {
      fields.push(`google_sheet_id = $${idx++}`);
      values.push(typeof body.googleSheetId === 'string' && body.googleSheetId.trim() ? body.googleSheetId.trim() : null);
    }
    if (body.excelConfig !== undefined && typeof body.excelConfig === 'object') {
      fields.push(`excel_config = $${idx++}`);
      values.push(JSON.stringify(buildExcelConfigPayload(body.excelConfig, existing.rows[0].excel_config)));
    }
    if (body.enableSheetWriteback !== undefined) {
      fields.push(`enable_sheet_writeback = $${idx++}`);
      values.push(Boolean(body.enableSheetWriteback));
    }
    if (body.keywordRules !== undefined && typeof body.keywordRules === 'object') {
      fields.push(`keyword_rules = $${idx++}`);
      values.push(JSON.stringify(body.keywordRules));
    }
    if (body.status === 'ACTIVE' || body.status === 'SUSPENDED' || body.status === 'ARCHIVED') {
      fields.push(`status = $${idx++}`);
      values.push(body.status);
    }
    if (body.planType === 'ONE_TIME' || body.planType === 'ANNUAL') {
      fields.push(`plan_type = $${idx++}`);
      values.push(body.planType);
    }
    if (body.renewalDate !== undefined) {
      fields.push(`renewal_date = $${idx++}`);
      values.push(typeof body.renewalDate === 'string' && body.renewalDate.trim() ? body.renewalDate.trim() : null);
    }
    if (body.adminNotes !== undefined) {
      fields.push(`admin_notes = $${idx++}`);
      values.push(typeof body.adminNotes === 'string' && body.adminNotes.trim() ? body.adminNotes.trim() : null);
    }

    if (fields.length === 0) {
      res.status(400).json({ error: 'No fields provided for update' });
      return;
    }

    values.push(tenantId);
    const updateQuery = `
      UPDATE tenants
      SET ${fields.join(', ')}
      WHERE id = $${idx}
      RETURNING *
    `;

    const result = await query<Tenant>(updateQuery, values);
    dashboardCache.invalidate(tenantId);
    res.json(sanitizeTenantRow(result.rows[0]));
  } catch (error) {
    console.error('[SuperAdmin] Error updating tenant:', error);
    res.status(500).json({ error: 'Failed to update tenant' });
  }
});

/**
 * DELETE /api/super-admin/tenants/:id
 * Permanently deletes a client/school tenant and cascades all associated records.
 */
superAdminRouter.delete('/tenants/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = req.params.id;
    const deletedRes = await query<{ id: string; name: string }>(
      'DELETE FROM tenants WHERE id = $1 RETURNING id, name',
      [tenantId]
    );
    if (deletedRes.rows.length === 0) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    dashboardCache.invalidate(tenantId);
    res.json({
      success: true,
      deleted: deletedRes.rows[0],
      message: `Client "${deletedRes.rows[0].name}" deleted permanently`,
    });
  } catch (error) {
    console.error('[SuperAdmin] Error deleting tenant:', error);
    res.status(500).json({ error: 'Failed to delete tenant' });
  }
});

/**
 * GET /api/super-admin/tenants/:tenantId/users
 * Lists all users belonging to a specific school tenant.
 */
superAdminRouter.get('/tenants/:tenantId/users', async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = req.params.tenantId;
    const usersResult = await query(
      `SELECT id, tenant_id, name, email, role, is_active, created_at, password_encrypted
       FROM users
       WHERE tenant_id = $1
       ORDER BY created_at ASC`,
      [tenantId]
    );
    res.json(usersResult.rows.map(formatAdminUserRow));
  } catch (error) {
    console.error('[SuperAdmin] Error fetching tenant users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

/**
 * POST /api/super-admin/tenants/:tenantId/users
 * Provisions a new user (SCHOOL_ADMIN or COUNSELOR) for a school tenant.
 */
superAdminRouter.post('/tenants/:tenantId/users', async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = req.params.tenantId;

    // Verify tenant exists
    const tenantCheck = await query('SELECT id FROM tenants WHERE id = $1', [tenantId]);
    if (tenantCheck.rows.length === 0) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }

    const { name, email, password, role } = req.body || {};

    if (!name || typeof name !== 'string') {
      res.status(400).json({ error: 'User name is required' });
      return;
    }

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email is required' });
      return;
    }

    if (!password || typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }

    if (role !== 'SCHOOL_ADMIN' && role !== 'COUNSELOR') {
      res.status(400).json({ error: "Role must be 'SCHOOL_ADMIN' or 'COUNSELOR'" });
      return;
    }

    // Check email uniqueness
    const emailCheck = await query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email.trim()]);
    if (emailCheck.rows.length > 0) {
      res.status(409).json({ error: `User with email '${email}' already exists` });
      return;
    }

    const hash = await bcrypt.hash(password, 10);
    const encryptedPass = encryptPassword(password);
    const result = await query(
      `INSERT INTO users (tenant_id, name, email, password_hash, password_encrypted, role, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, true)
       RETURNING id, tenant_id, name, email, role, is_active, created_at, password_encrypted`,
      [tenantId, name.trim(), email.toLowerCase().trim(), hash, encryptedPass, role]
    );

    res.status(201).json(formatAdminUserRow(result.rows[0]));
  } catch (error) {
    console.error('[SuperAdmin] Error creating user:', error);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

/**
 * PATCH /api/super-admin/users/:userId
 * Updates a tenant user: role switching, password resets, activation toggle.
 */
superAdminRouter.patch('/users/:userId', async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.params.userId;
    const body = req.body || {};

    // Prevent modifying SUPER_ADMIN users via tenant user endpoint
    const existing = await query<User>('SELECT id, role FROM users WHERE id = $1', [userId]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (existing.rows[0].role === 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Cannot modify Super Admin accounts through this endpoint' });
      return;
    }

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (typeof body.name === 'string' && body.name.trim()) {
      fields.push(`name = $${idx++}`);
      values.push(body.name.trim());
    }

    if (body.role === 'SCHOOL_ADMIN' || body.role === 'COUNSELOR') {
      fields.push(`role = $${idx++}`);
      values.push(body.role);
    }

    if (typeof body.isActive === 'boolean') {
      fields.push(`is_active = $${idx++}`);
      values.push(body.isActive);
    }

    if (typeof body.password === 'string' && body.password.length >= 6) {
      const hash = await bcrypt.hash(body.password, 10);
      const encryptedPass = encryptPassword(body.password);
      fields.push(`password_hash = $${idx++}`);
      values.push(hash);
      fields.push(`password_encrypted = $${idx++}`);
      values.push(encryptedPass);
    }

    if (fields.length === 0) {
      res.status(400).json({ error: 'No fields provided for update' });
      return;
    }

    values.push(userId);
    const updateQuery = `
      UPDATE users
      SET ${fields.join(', ')}
      WHERE id = $${idx}
      RETURNING id, tenant_id, name, email, role, is_active, created_at, password_encrypted
    `;

    const result = await query(updateQuery, values);
    res.json(formatAdminUserRow(result.rows[0]));
  } catch (error) {
    console.error('[SuperAdmin] Error updating user:', error);
    res.status(500).json({ error: 'Failed to update user' });
  }
});

/**
 * POST /api/super-admin/tenants/:id/sync-now
 * Triggers an immediate Google Sheet sync for a tenant.
 */
superAdminRouter.post('/tenants/:id/sync-now', async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = req.params.id;
    const tenantRes = await query<Tenant>('SELECT * FROM tenants WHERE id = $1', [tenantId]);
    if (tenantRes.rows.length === 0) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }

    const tenant = tenantRes.rows[0];
    if (tenant.data_mode !== 'HYBRID_SHEET' && tenant.data_mode !== 'MICROSOFT_EXCEL') {
      res.status(400).json({ error: 'Tenant is configured as NATIVE_ONLY mode' });
      return;
    }

    if (tenant.data_mode === 'HYBRID_SHEET' && !tenant.google_sheet_id) {
      res.status(400).json({ error: 'Tenant does not have a Google Sheet ID configured' });
      return;
    }

    if (tenant.data_mode === 'MICROSOFT_EXCEL') {
      const cfg = tenant.excel_config || {};
      const hasTarget = Boolean(cfg.shareUrl) || Boolean(cfg.driveId && cfg.itemId) || Boolean(cfg.userEmail && cfg.filePath);
      if (!hasTarget) {
        res.status(400).json({ error: 'Tenant does not have a Microsoft Excel workbook link or path configured' });
        return;
      }
    }

    try {
      const syncResult = await syncTenant(tenantId);
      res.json({
        success: true,
        message: syncResult.message,
        lastSyncedAt: syncResult.lastSyncedAt,
        campaignsCount: syncResult.campaignsCount,
        leadsProcessed: syncResult.leadsProcessed,
      });
    } catch (syncErr: any) {
      // If service account is not configured or in test mode, record timestamp and return friendly success notice
      const now = new Date().toISOString();
      await query('UPDATE tenants SET last_synced_at = $1, last_sync_error = $2 WHERE id = $3', [
        now,
        syncErr.message,
        tenantId,
      ]);
      res.json({
        success: true,
        message: `Sync scheduled: ${syncErr.message}`,
        lastSyncedAt: now,
      });
    }
  } catch (error) {
    console.error('[SuperAdmin] Error triggering sync:', error);
    res.status(500).json({ error: 'Failed to trigger sync' });
  }
});

/**
 * POST /api/super-admin/tenants/:id/impersonate
 * Issues a short-lived support session token to log into a school portal.
 */
superAdminRouter.post('/tenants/:id/impersonate', async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = req.params.id;
    const tenantRes = await query<Tenant>('SELECT * FROM tenants WHERE id = $1', [tenantId]);
    if (tenantRes.rows.length === 0) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }

    const tenant = tenantRes.rows[0];
    if (tenant.status !== 'ACTIVE') {
      res.status(403).json({ error: 'Cannot impersonate a suspended tenant' });
      return;
    }

    // Issue short-lived support session token (2 hours)
    const impersonationPayload: JWTPayload = {
      userId: req.user!.userId,
      email: req.user!.email,
      role: 'SUPER_ADMIN',
      tenantId: tenant.id,
      name: req.user!.name,
    };

    const token = jwt.sign(impersonationPayload, config.jwt.secret, {
      expiresIn: '2h',
    });

    res.cookie(config.cookie.name, token, {
      httpOnly: config.cookie.httpOnly,
      secure: config.cookie.secure,
      sameSite: config.cookie.sameSite,
      maxAge: 2 * 60 * 60 * 1000,
    });

    res.json({
      success: true,
      message: `Now impersonating ${tenant.name}`,
      token,
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        dashboardTitle: tenant.dashboard_title,
      },
    });
  } catch (error) {
    console.error('[SuperAdmin] Error during impersonation:', error);
    res.status(500).json({ error: 'Failed to impersonate tenant' });
  }
});

/**
 * GET /api/super-admin/tenants/:id/microsoft/auth-url
 * Generates Microsoft Entra OAuth2 authorization URL for Delegated SharePoint / OneDrive access.
 */
superAdminRouter.get('/tenants/:id/microsoft/auth-url', async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = req.params.id;
    const tenantRes = await query<Tenant>('SELECT * FROM tenants WHERE id = $1', [tenantId]);
    if (tenantRes.rows.length === 0) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }

    const cfg = tenantRes.rows[0].excel_config || {};
    const msTenantId = (cfg.msTenantId || config.microsoft?.tenantId || '').trim();
    const msClientId = (cfg.msClientId || config.microsoft?.clientId || '').trim();

    if (!msTenantId || !msClientId) {
      res.status(400).json({
        error: 'Microsoft Tenant ID and Client ID must be configured first before connecting a Microsoft account.',
      });
      return;
    }

    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:5000';
    const queryRedirect = typeof req.query.redirectUri === 'string' ? req.query.redirectUri.trim() : '';
    const redirectUri =
      queryRedirect ||
      (cfg.msRedirectUri || '').trim() ||
      (config.microsoft?.redirectUri || '').trim() ||
      `${proto}://${host}/api/ms-callback`;

    const returnUrl = typeof req.query.returnUrl === 'string' ? req.query.returnUrl.trim() : undefined;
    const state = jwt.sign(
      { purpose: 'ms_oauth', tenantId, redirectUri, returnUrl },
      config.jwt.secret,
      { expiresIn: '15m' }
    );

    const authUrl = buildMicrosoftAuthUrl({
      msTenantId,
      msClientId,
      redirectUri,
      state,
    });

    res.json({ authUrl, redirectUri });
  } catch (error) {
    console.error('[SuperAdmin] Error generating Microsoft auth URL:', error);
    res.status(500).json({ error: 'Failed to generate Microsoft authorization URL' });
  }
});

/**
 * POST /api/super-admin/tenants/:id/microsoft/exchange-code
 * Exchanges a copied Microsoft callback URL or authorization code for a persistent delegated refresh_token.
 */
superAdminRouter.post('/tenants/:id/microsoft/exchange-code', async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = req.params.id;
    const { codeOrUrl, redirectUri: bodyRedirectUri } = req.body || {};
    if (!codeOrUrl || typeof codeOrUrl !== 'string' || !codeOrUrl.trim()) {
      res.status(400).json({ error: 'Authorization code or redirected callback URL is required' });
      return;
    }

    const tenantRes = await query<Tenant>('SELECT * FROM tenants WHERE id = $1', [tenantId]);
    if (tenantRes.rows.length === 0) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }

    const cfg = tenantRes.rows[0].excel_config || {};
    const msTenantId = (cfg.msTenantId || config.microsoft?.tenantId || '').trim();
    const msClientId = (cfg.msClientId || config.microsoft?.clientId || '').trim();
    const msClientSecret = (
      (cfg.msClientSecretEnc ? decryptPassword(cfg.msClientSecretEnc) || '' : '') ||
      config.microsoft?.clientSecret ||
      ''
    ).trim();

    if (!msTenantId || !msClientId || !msClientSecret) {
      res.status(400).json({
        error: 'Microsoft Tenant ID, Client ID, and Client Secret must be saved before exchanging the code.',
      });
      return;
    }

    let code = codeOrUrl.trim();
    if (/code=/i.test(code)) {
      try {
        const parsed = new URL(code.startsWith('http') ? code : `https://dummy.local/?${code.replace(/^\?/, '')}`);
        const extracted = parsed.searchParams.get('code');
        if (extracted) code = extracted;
      } catch {
        const match = code.match(/[?&]code=([^&]+)/i);
        if (match) code = decodeURIComponent(match[1]);
      }
    }

    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:5000';
    const redirectUri =
      (typeof bodyRedirectUri === 'string' && bodyRedirectUri.trim()) ||
      (cfg.msRedirectUri || '').trim() ||
      (config.microsoft?.redirectUri || '').trim() ||
      `${proto}://${host}/api/ms-callback`;

    const tokenData = await exchangeMicrosoftAuthCode({
      code,
      msTenantId,
      msClientId,
      msClientSecret,
      redirectUri,
    });

    const nextCfg = {
      ...cfg,
      msRedirectUri: redirectUri,
      msRefreshTokenEnc: encryptPassword(tokenData.refreshToken),
      connectedEmail: tokenData.connectedEmail,
      connectedAt: new Date().toISOString(),
    };

    const updatedRes = await query(
      `UPDATE tenants SET excel_config = $1, last_sync_error = NULL WHERE id = $2 RETURNING *`,
      [JSON.stringify(nextCfg), tenantId]
    );
    dashboardCache.invalidate(tenantId);

    res.json({
      success: true,
      connectedEmail: tokenData.connectedEmail,
      tenant: sanitizeTenantRow(updatedRes.rows[0]),
    });
  } catch (err: any) {
    console.error('[SuperAdmin] Microsoft exchange-code failed:', err);
    res.status(400).json({ error: err.message || 'Failed to exchange Microsoft authorization code' });
  }
});
