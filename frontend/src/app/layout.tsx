import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lead Follow-Up & Campaign Intelligence',
  description: 'Multi-Tenant Lead Follow-Up, CRM Sync & Campaign Analytics Platform',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" dir="auto">
      <body className="min-h-screen bg-[#F6F8FC] text-slate-900 antialiased selection:bg-[#10457C]/15 selection:text-[#10457C]">
        {children}
      </body>
    </html>
  );
}

