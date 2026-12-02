'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, KeyRound, Link2 } from 'lucide-react';
import { ExcelConfig } from '../../types';
import PasswordInput from './PasswordInput';
import MicrosoftExcelNoticeBoard from './MicrosoftExcelNoticeBoard';

interface Props {
  excelConfig: ExcelConfig;
  onChange: (next: ExcelConfig) => void;
  showSecretConfiguredNotice?: boolean;
}

export default function MicrosoftExcelFields({
  excelConfig,
  onChange,
  showSecretConfiguredNotice = false,
}: Props) {
  const [showAdvancedPath, setShowAdvancedPath] = useState<boolean>(
    Boolean(excelConfig.userEmail || excelConfig.filePath || excelConfig.driveId || excelConfig.itemId)
  );
  const [showAzureCreds, setShowAzureCreds] = useState<boolean>(
    Boolean(excelConfig.msTenantId || excelConfig.msClientId || excelConfig.hasClientSecret)
  );

  const patch = (partial: Partial<ExcelConfig>) => {
    onChange({ ...excelConfig, ...partial });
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
          placeholder="https://company.sharepoint.com/:x:/s/... or https://1drv.ms/x/..."
          className="w-full px-3.5 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-sky-500/20 focus:border-sky-600 focus:outline-none transition"
        />
        <p className="text-[11px] text-slate-400 mt-1">
          Open your <code className="font-mono">.xlsx</code> in Excel Online / OneDrive / SharePoint → Share → Copy link.
        </p>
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

      {/* Per-Client Azure App Override */}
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
                  Microsoft Tenant ID (Directory ID)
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
                  Azure App Client ID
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
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Azure App Client Secret{' '}
                {showSecretConfiguredNotice && excelConfig.hasClientSecret && (
                  <span className="text-emerald-700 font-semibold">(Configured — leave blank to keep existing)</span>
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
          </div>
        )}
      </div>

      <MicrosoftExcelNoticeBoard defaultOpen={false} />
    </div>
  );
}
