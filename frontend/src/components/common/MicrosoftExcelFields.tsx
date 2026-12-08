'use client';

import { useState, useEffect } from 'react';
import { ChevronDown, ChevronUp, KeyRound, Link2, CheckCircle2, ExternalLink, AlertCircle, RefreshCw, Copy, Check } from 'lucide-react';
import { ExcelConfig, TenantRecord } from '../../types';
import { getMicrosoftAuthUrl, exchangeMicrosoftCode, getSuperAdminTenantById } from '../../lib/api';
import PasswordInput from './PasswordInput';
import MicrosoftExcelNoticeBoard from './MicrosoftExcelNoticeBoard';

interface Props {
  tenantId?: string;
  excelConfig: ExcelConfig;
  onChange: (next: ExcelConfig) => void;
  onBeforeConnect?: () => Promise<void>;
  onTenantRefreshed?: (updated: TenantRecord) => void;
  showSecretConfiguredNotice?: boolean;
}

export default function MicrosoftExcelFields({
  tenantId,
  excelConfig,
  onChange,
  onBeforeConnect,
  onTenantRefreshed,
  showSecretConfiguredNotice = false,
}: Props) {
  const [showAdvancedPath, setShowAdvancedPath] = useState<boolean>(
    Boolean(excelConfig.userEmail || excelConfig.filePath || excelConfig.driveId || excelConfig.itemId)
  );
  const [showAzureCreds, setShowAzureCreds] = useState<boolean>(
    Boolean(
      excelConfig.msTenantId ||
        excelConfig.msClientId ||
        excelConfig.hasClientSecret ||
        excelConfig.msRedirectUri ||
        !tenantId
    )
  );
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectSuccess, setConnectSuccess] = useState<string | null>(null);
  const [generatedAuthUrl, setGeneratedAuthUrl] = useState<string | null>(null);
  const [copiedAuthUrl, setCopiedAuthUrl] = useState(false);
  const [showManualExchange, setShowManualExchange] = useState(false);
  const [manualCodeOrUrl, setManualCodeOrUrl] = useState('');
  const [exchanging, setExchanging] = useState(false);

  const patch = (partial: Partial<ExcelConfig>) => {
    onChange({ ...excelConfig, ...partial });
  };

  useEffect(() => {
    if (!tenantId) return;
    const handleMessage = async (event: MessageEvent) => {
      if (event.data && event.data.type === 'MS_OAUTH_SUCCESS' && event.data.tenantId === tenantId) {
        setConnectError(null);
        setConnectSuccess(
          `Connected Microsoft account${event.data.connectedEmail ? ` (${event.data.connectedEmail})` : ''}!`
        );
        try {
          const refreshed = await getSuperAdminTenantById(tenantId);
          if (refreshed.excel_config) {
            onChange({ ...refreshed.excel_config, msClientSecret: '' });
          }
          onTenantRefreshed?.(refreshed);
        } catch {
          patch({
            hasRefreshToken: true,
            connectedEmail: event.data.connectedEmail || null,
            connectedAt: new Date().toISOString(),
          });
        }
      } else if (event.data && event.data.type === 'MS_OAUTH_ERROR') {
        setConnectError(event.data.error || 'Microsoft connection failed');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [tenantId]);

  const handleConnectMicrosoft = async () => {
    if (!tenantId) return;
    setConnecting(true);
    setConnectError(null);
    setConnectSuccess(null);

    // Open blank window synchronously during click gesture so Chrome does not block async popup
    const popup = window.open('about:blank', '_blank', 'width=560,height=700,scrollbars=yes');
    if (popup) {
      try {
        popup.document.write(
          '<div style="font-family:system-ui,sans-serif;padding:32px;text-align:center;color:#334155"><h3>Connecting to Microsoft 365...</h3><p>Preparing secure sign-in window, please wait.</p></div>'
        );
      } catch {
        // Ignore cross-origin/document write restrictions
      }
    }

    try {
      if (onBeforeConnect) {
        await onBeforeConnect();
      }
      const { authUrl } = await getMicrosoftAuthUrl(tenantId, {
        redirectUri: excelConfig.msRedirectUri || undefined,
        returnUrl: window.location.href,
      });

      setGeneratedAuthUrl(authUrl);

      if (popup && !popup.closed) {
        popup.location.href = authUrl;
        popup.focus();
      }
    } catch (err: any) {
      if (popup && !popup.closed) {
        popup.close();
      }
      setConnectError(err.message || 'Failed to initiate Microsoft OAuth login');
    } finally {
      setConnecting(false);
    }
  };

  const handleCopyAuthUrl = async () => {
    if (!generatedAuthUrl) return;
    try {
      await navigator.clipboard.writeText(generatedAuthUrl);
      setCopiedAuthUrl(true);
      setTimeout(() => setCopiedAuthUrl(false), 2000);
    } catch {
      window.prompt('Copy Microsoft Sign-In Link:', generatedAuthUrl);
    }
  };

  const handleManualExchange = async () => {
    if (!tenantId || !manualCodeOrUrl.trim()) return;
    setExchanging(true);
    setConnectError(null);
    setConnectSuccess(null);
    try {
      if (onBeforeConnect) {
        await onBeforeConnect();
      }
      const res = await exchangeMicrosoftCode(tenantId, {
        codeOrUrl: manualCodeOrUrl.trim(),
        redirectUri: excelConfig.msRedirectUri || undefined,
      });
      setManualCodeOrUrl('');
      setShowManualExchange(false);
      setConnectSuccess(
        `Connected Microsoft account${res.connectedEmail ? ` (${res.connectedEmail})` : ''}!`
      );
      if (res.tenant?.excel_config) {
        onChange({ ...res.tenant.excel_config, msClientSecret: '' });
        onTenantRefreshed?.(res.tenant);
      }
    } catch (err: any) {
      setConnectError(err.message || 'Failed to exchange Microsoft authorization code');
    } finally {
      setExchanging(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5 text-sky-600" />
          <span>OneDrive / SharePoint Excel Share Link</span>
        </label>
        <input
          type="url"
          value={excelConfig.shareUrl || ''}
          onChange={(e) => patch({ shareUrl: e.target.value })}
          placeholder="https://company-my.sharepoint.com/:x:/..."
          className="w-full px-3.5 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-sky-500/20 focus:border-sky-600 focus:outline-none transition"
        />
        <p className="text-[11px] text-slate-400 mt-1">
          Open your <code className="font-mono">.xlsx</code> in Excel Online / OneDrive / SharePoint → Share → Copy link.
        </p>
      </div>

      {/* Delegated Microsoft OAuth2 Connection Card */}
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              {excelConfig.hasRefreshToken ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Microsoft 365 Account Connected</span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  <span>Microsoft 365 Authorization (Required for Delegated Permissions)</span>
                </>
              )}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {excelConfig.hasRefreshToken ? (
                <>
                  Signed in as <strong>{excelConfig.connectedEmail || 'Authorized Microsoft User'}</strong>. Background 60s sync &amp; writeback use a persistent offline token.
                </>
              ) : tenantId ? (
                'Click below to sign in once with the Microsoft 365 user who owns or has edit access to the Excel file.'
              ) : (
                'Save the client first, then open Edit to click "Connect Microsoft 365 Account" (for Delegated Files.ReadWrite + offline_access).'
              )}
            </p>
          </div>

          {tenantId && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleConnectMicrosoft}
                disabled={connecting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0078D4] hover:bg-[#0063B1] text-white text-xs font-bold shadow-xs transition disabled:opacity-50 cursor-pointer"
              >
                {connecting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5" />
                )}
                <span>{excelConfig.hasRefreshToken ? 'Reconnect Microsoft 365' : 'Connect Microsoft 365 Account'}</span>
              </button>
              {excelConfig.hasRefreshToken && (
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      clearRefreshToken: true,
                      hasRefreshToken: false,
                      connectedEmail: null,
                      connectedAt: null,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 transition cursor-pointer"
                >
                  Disconnect
                </button>
              )}
            </div>
          )}
        </div>

        {connectError && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium">
            ⚠ {connectError}
          </div>
        )}
        {connectSuccess && (
          <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium">
            ✓ {connectSuccess}
          </div>
        )}

        {generatedAuthUrl && !excelConfig.hasRefreshToken && (
          <div className="p-2.5 rounded-xl bg-white border border-sky-200 space-y-2">
            <p className="text-[11px] font-semibold text-slate-700">
              Sign-in link ready — open it directly or copy and send it to your client to authorize:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={generatedAuthUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0078D4] hover:bg-[#0063B1] text-white text-[11px] font-bold transition"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open Microsoft Sign-In</span>
              </a>
              <button
                type="button"
                onClick={handleCopyAuthUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold transition cursor-pointer"
              >
                {copiedAuthUrl ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copiedAuthUrl ? 'Copied Link!' : 'Copy Sign-In Link for Client'}</span>
              </button>
            </div>
          </div>
        )}

        {tenantId && (
          <div>
            <button
              type="button"
              onClick={() => setShowManualExchange(!showManualExchange)}
              className="text-[11px] font-semibold text-sky-700 hover:text-sky-950 underline cursor-pointer"
            >
              {showManualExchange ? 'Hide manual code exchange' : 'Redirect landed elsewhere? Paste callback URL / code manually'}
            </button>

            {showManualExchange && (
              <div className="mt-2 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={manualCodeOrUrl}
                  onChange={(e) => setManualCodeOrUrl(e.target.value)}
                  placeholder="Paste full redirected URL (https://.../api/ms-callback?code=...) or code"
                  className="flex-1 px-3 py-1.5 text-xs font-mono bg-white border border-sky-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
                <button
                  type="button"
                  onClick={handleManualExchange}
                  disabled={exchanging || !manualCodeOrUrl.trim()}
                  className="px-3 py-1.5 rounded-lg bg-[#10457C] hover:bg-[#0A2B4E] text-white text-xs font-bold disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  {exchanging ? 'Authorizing...' : 'Complete Authorization'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Alternative Path / Direct Drive IDs */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowAdvancedPath(!showAdvancedPath)}
          className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <span>Alternative: Owner Email &amp; File Path or Drive / Item IDs</span>
          {showAdvancedPath ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showAdvancedPath && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                OneDrive Owner Email
              </label>
              <input
                type="email"
                value={excelConfig.userEmail || ''}
                onChange={(e) => patch({ userEmail: e.target.value })}
                placeholder="owner@company.com"
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                File Path in Drive
              </label>
              <input
                type="text"
                value={excelConfig.filePath || ''}
                onChange={(e) => patch({ filePath: e.target.value })}
                placeholder="Leads/2026-Admissions.xlsx"
                className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Graph Drive ID (Optional)
              </label>
              <input
                type="text"
                value={excelConfig.driveId || ''}
                onChange={(e) => patch({ driveId: e.target.value })}
                placeholder="b!..."
                className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Graph Item ID (Optional)
              </label>
              <input
                type="text"
                value={excelConfig.itemId || ''}
                onChange={(e) => patch({ itemId: e.target.value })}
                placeholder="01ABC..."
                className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
            </div>
          </div>
        )}
      </div>

      {/* Per-Client Azure App Credentials & Redirect URI */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowAzureCreds(!showAzureCreds)}
          className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-sky-600" />
            <span>Microsoft 365 Azure App Credentials (per-client or use server .env)</span>
          </span>
          {showAzureCreds ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showAzureCreds && (
          <div className="space-y-3 pt-2 border-t border-slate-200/70">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Directory (Tenant) ID
                </label>
                <input
                  type="text"
                  value={excelConfig.msTenantId || ''}
                  onChange={(e) => patch({ msTenantId: e.target.value })}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Application (Client) ID
                </label>
                <input
                  type="text"
                  value={excelConfig.msClientId || ''}
                  onChange={(e) => patch({ msClientId: e.target.value })}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Client Secret Value{' '}
                  {showSecretConfiguredNotice && excelConfig.hasClientSecret && (
                    <span className="text-emerald-700 font-semibold">(Saved)</span>
                  )}
                </label>
                <PasswordInput
                  value={excelConfig.msClientSecret || ''}
                  onChange={(e) => patch({ msClientSecret: e.target.value })}
                  placeholder={
                    showSecretConfiguredNotice && excelConfig.hasClientSecret
                      ? '•••••••••••• (leave blank to preserve)'
                      : 'Paste Azure client secret value'
                  }
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Registered Redirect URI (Optional)
                </label>
                <input
                  type="url"
                  value={excelConfig.msRedirectUri || ''}
                  onChange={(e) => patch({ msRedirectUri: e.target.value })}
                  placeholder="https://your-dashboard.com/api/ms-callback"
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <MicrosoftExcelNoticeBoard defaultOpen={false} />
    </div>
  );
}
