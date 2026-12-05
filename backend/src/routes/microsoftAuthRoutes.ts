import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { query } from '../db/index.js';
import { encryptPassword, decryptPassword } from '../utils/passwordVault.js';
import { exchangeMicrosoftAuthCode } from '../services/microsoftExcelService.js';
import { dashboardCache } from '../services/dashboardCache.js';

interface MsOAuthStatePayload {
  purpose: 'ms_oauth';
  tenantId: string;
  redirectUri: string;
  returnUrl?: string;
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCallbackPage(options: {
  ok: boolean;
  title: string;
  message: string;
  tenantId?: string;
  connectedEmail?: string | null;
  returnUrl?: string;
}): string {
  const payloadJson = JSON.stringify({
    type: options.ok ? 'MS_OAUTH_SUCCESS' : 'MS_OAUTH_ERROR',
    tenantId: options.tenantId || '',
    connectedEmail: options.connectedEmail || null,
    error: options.ok ? null : options.message,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(options.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { max-width: 440px; width: 100%; background: #fff; border: 1px solid #e2e8f0; border-radius: 18px; padding: 28px; box-shadow: 0 10px 30px rgba(15,23,42,0.08); text-align: center; }
    .badge { display: inline-block; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; margin-bottom: 12px; background: ${options.ok ? '#ecfdf5' : '#fef2f2'}; color: ${options.ok ? '#047857' : '#b91c1c'}; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 13px; color: #475569; line-height: 1.5; margin: 0 0 18px; }
    a.btn, button.btn { display: inline-block; background: #10457C; color: #fff; text-decoration: none; border: 0; border-radius: 10px; padding: 10px 18px; font-size: 13px; font-weight: 700; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${options.ok ? 'Connected' : 'Connection Error'}</div>
    <h1>${escapeHtml(options.title)}</h1>
    <p>${escapeHtml(options.message)}</p>
    ${options.returnUrl ? `<a class="btn" href="${escapeHtml(options.returnUrl)}">Return to Dashboard</a>` : '<button class="btn" onclick="window.close()">Close Window</button>'}
  </div>
  <script>
    (function() {
      var data = ${payloadJson};
      if (window.opener && !window.opener.closed) {
        try { window.opener.postMessage(data, '*'); } catch (e) {}
        if (data.type === 'MS_OAUTH_SUCCESS') {
          setTimeout(function() { window.close(); }, 900);
        }
      }
    })();
  </script>
</body>
</html>`;
}

export async function handleMicrosoftOAuthCallback(req: Request, res: Response): Promise<void> {
  const errParam = typeof req.query.error === 'string' ? req.query.error : '';
  const errDesc = typeof req.query.error_description === 'string' ? req.query.error_description : '';
  const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
  const stateToken = typeof req.query.state === 'string' ? req.query.state.trim() : '';

  if (errParam) {
    res.status(400).send(
      renderCallbackPage({
        ok: false,
        title: 'Microsoft Authorization Denied',
        message: errDesc || errParam,
      })
    );
    return;
  }

  if (!code || !stateToken) {
    res.status(400).send(
      renderCallbackPage({
        ok: false,
        title: 'Missing Authorization Code',
        message: 'Required "code" or "state" query parameter is missing from the callback request.',
      })
    );
    return;
  }

  let payload: MsOAuthStatePayload;
  try {
    const decoded = jwt.verify(stateToken, config.jwt.secret) as MsOAuthStatePayload;
    if (decoded?.purpose !== 'ms_oauth' || !decoded.tenantId || !decoded.redirectUri) {
      throw new Error('Invalid state payload');
    }
    payload = decoded;
  } catch {
    res.status(400).send(
      renderCallbackPage({
        ok: false,
        title: 'Expired or Invalid State',
        message: 'The Microsoft sign-in session expired or is invalid. Please click "Connect Microsoft 365" again.',
      })
    );
    return;
  }

  try {
    const tenantRes = await query('SELECT id, excel_config FROM tenants WHERE id = $1', [payload.tenantId]);
    if (tenantRes.rows.length === 0) {
      res.status(404).send(
        renderCallbackPage({
          ok: false,
          title: 'Client Not Found',
          message: 'The client workspace associated with this Microsoft login could not be found.',
        })
      );
      return;
    }

    const existingCfg = tenantRes.rows[0].excel_config || {};
    const msTenantId = (existingCfg.msTenantId || config.microsoft?.tenantId || '').trim();
    const msClientId = (existingCfg.msClientId || config.microsoft?.clientId || '').trim();
    const msClientSecret = (
      (existingCfg.msClientSecretEnc ? decryptPassword(existingCfg.msClientSecretEnc) || '' : '') ||
      config.microsoft?.clientSecret ||
      ''
    ).trim();

    if (!msTenantId || !msClientId || !msClientSecret) {
      res.status(400).send(
        renderCallbackPage({
          ok: false,
          title: 'Missing Azure App Credentials',
          message: 'Please save the Microsoft Tenant ID, Client ID, and Client Secret in client settings first.',
          returnUrl: payload.returnUrl,
        })
      );
      return;
    }

    const tokenData = await exchangeMicrosoftAuthCode({
      code,
      msTenantId,
      msClientId,
      msClientSecret,
      redirectUri: payload.redirectUri,
    });

    const nextCfg = {
      ...existingCfg,
      msRedirectUri: payload.redirectUri,
      msRefreshTokenEnc: encryptPassword(tokenData.refreshToken),
      connectedEmail: tokenData.connectedEmail,
      connectedAt: new Date().toISOString(),
    };

    await query(
      `UPDATE tenants SET excel_config = $1, last_sync_error = NULL WHERE id = $2`,
      [JSON.stringify(nextCfg), payload.tenantId]
    );
    dashboardCache.invalidate(payload.tenantId);

    res.status(200).send(
      renderCallbackPage({
        ok: true,
        title: 'Microsoft 365 Connected!',
        message: `Authorized${tokenData.connectedEmail ? ` as ${tokenData.connectedEmail}` : ''}. Live SharePoint / Excel sync is ready.`,
        tenantId: payload.tenantId,
        connectedEmail: tokenData.connectedEmail,
        returnUrl: payload.returnUrl,
      })
    );
  } catch (err: any) {
    console.error('[MicrosoftOAuth] Callback exchange error:', err);
    res.status(500).send(
      renderCallbackPage({
        ok: false,
        title: 'Microsoft Token Exchange Failed',
        message: err.message || 'Failed to complete Microsoft OAuth sign-in.',
        returnUrl: payload.returnUrl,
      })
    );
  }
}
