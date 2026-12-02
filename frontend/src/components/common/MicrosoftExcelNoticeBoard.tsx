'use client';

import { useState } from 'react';
import { FileSpreadsheet, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';

interface Props {
  defaultOpen?: boolean;
}

export default function MicrosoftExcelNoticeBoard({ defaultOpen = false }: Props) {
  const [isOpen, setIsOpen] = useState<boolean>(defaultOpen);

  return (
    <div className="rounded-2xl border border-sky-200/80 bg-sky-50/50 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sky-950 font-bold text-xs">
          <FileSpreadsheet className="w-4 h-4 text-sky-700" />
          <span>How to Link Microsoft Excel (OneDrive / SharePoint)</span>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="text-[11px] font-semibold text-sky-700 hover:text-sky-950 flex items-center gap-1 cursor-pointer"
        >
          <span>{isOpen ? 'Collapse' : 'View Setup Checklist'}</span>
          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {isOpen && (
        <div className="space-y-2.5 pt-2 border-t border-sky-200/60 text-[11px] text-slate-700 leading-relaxed">
          <div className="flex items-start gap-2 bg-white rounded-xl p-2.5 border border-sky-100">
            <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-slate-900">1. What to Request from Client IT (Microsoft 365 Admin)</p>
              <ul className="list-disc ps-4 mt-1 space-y-0.5 text-slate-600">
                <li>
                  <strong>Azure AD / Entra ID App Registration</strong> (can be set in server <code className="font-mono">.env</code> or per client above):
                  <strong> Tenant ID</strong>, <strong>Client ID</strong>, and <strong>Client Secret</strong>.
                </li>
                <li>
                  Microsoft Graph <strong>Application permissions</strong> granted with Admin Consent:{' '}
                  <code className="font-mono bg-slate-100 px-1 rounded">Files.Read.All</code> (or{' '}
                  <code className="font-mono bg-slate-100 px-1 rounded">Files.ReadWrite.All</code> for two-way writeback) &amp;{' '}
                  <code className="font-mono bg-slate-100 px-1 rounded">Sites.Read.All</code> / <code className="font-mono bg-slate-100 px-1 rounded">Sites.ReadWrite.All</code> if hosted on SharePoint.
                </li>
              </ul>
            </div>
          </div>

          <div className="bg-white rounded-xl p-2.5 border border-sky-100">
            <p className="font-bold text-slate-900">2. Workbook Link or File Path</p>
            <p className="text-slate-600 mt-0.5">
              Open the <code className="font-mono">.xlsx</code> file in OneDrive / SharePoint → click <strong>Share → Copy Link</strong> and paste into <strong>Excel Workbook Share URL</strong> (or specify the owner&apos;s M365 Email + file path).
            </p>
          </div>

          <div className="bg-white rounded-xl p-2.5 border border-sky-100">
            <p className="font-bold text-slate-900">3. Worksheets &amp; Columns</p>
            <p className="text-slate-600 mt-0.5">
              Every visible worksheet tab in the workbook automatically syncs every 60 seconds as a campaign tab (using your existing <code className="font-mono">Date</code>, <code className="font-mono">Name</code>, <code className="font-mono">Phone</code>, <code className="font-mono">Followup 1-3</code>, and custom question columns).
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
