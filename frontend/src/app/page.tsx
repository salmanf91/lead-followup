'use client';

import { useEffect, useState } from 'react';
import {
  Shield,
  ArrowRight,
  Lock,
  Mail,
  AlertCircle,
  Clock,
  Sparkles,
} from 'lucide-react';
import { getTenantConfig, getMe, login, logout } from '../lib/api';
import { isAdminSlug, resolveSlugFromHost } from '../lib/tenantUrl';
import { PublicTenantConfig, AuthUser } from '../types';
import SuperAdminDashboard from '../components/super-admin/SuperAdminDashboard';
import SchoolDashboard from '../components/school-dashboard/SchoolDashboard';
import ChilliPagesLogo from '../components/common/ChilliPagesLogo';
import PasswordInput from '../components/common/PasswordInput';

export default function Home() {
  const [tenantConfig, setTenantConfig] = useState<PublicTenantConfig | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Subdomain slug (defaults to 'admin' unless host specifies e.g. digital.chillipages.com)
  const [defaultAdminSlug, setDefaultAdminSlug] = useState<string>('admin');
  const [activeSlug, setActiveSlug] = useState<string>('admin');
  const [customSlugInput, setCustomSlugInput] = useState<string>('');
  const [isLocalHost, setIsLocalHost] = useState<boolean>(false);

  const loadConfigAndUser = async (slugToLoad: string) => {
    setLoading(true);
    setError(null);
    try {
      const config = await getTenantConfig(slugToLoad);
      setTenantConfig(config);

      // Inject dynamic tenant primary color into CSS variable
      if (config.primaryColor) {
        document.documentElement.style.setProperty('--brand-primary', config.primaryColor);
      } else {
        document.documentElement.style.setProperty('--brand-primary', '#10457C');
      }

      // Check if user is already authenticated
      try {
        const authData = await getMe();
        setCurrentUser(authData.user);
      } catch {
        setCurrentUser(null);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load school portal');
      setTenantConfig(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Support direct ?tenant=<slug> query parameter (e.g. opening View in a new tab)
    if (typeof window !== 'undefined') {
      const hn = window.location.hostname.toLowerCase();
      setIsLocalHost(hn === 'localhost' || hn === '127.0.0.1' || hn.endsWith('.localhost'));
      const hostSlug = resolveSlugFromHost(window.location.hostname);
      const resolvedDefaultAdmin = hostSlug && isAdminSlug(hostSlug) ? hostSlug : 'admin';
      setDefaultAdminSlug(resolvedDefaultAdmin);

      const urlParams = new URLSearchParams(window.location.search);
      const tenantParam = urlParams.get('tenant');
      if (tenantParam && tenantParam.trim()) {
        const targetSlug = tenantParam.trim().toLowerCase();
        setActiveSlug(targetSlug);
        loadConfigAndUser(targetSlug);
        return;
      }

      if (hostSlug) {
        setActiveSlug(hostSlug);
        loadConfigAndUser(hostSlug);
        return;
      }
    }
    loadConfigAndUser(activeSlug);
  }, []);

  const handleSlugSwitch = (newSlug: string) => {
    const slug = newSlug.trim().toLowerCase();
    if (!slug) return;
    if (typeof window !== 'undefined' && window.location.search) {
      const url = new URL(window.location.href);
      if (isAdminSlug(slug)) {
        url.searchParams.delete('tenant');
      } else {
        url.searchParams.set('tenant', slug);
      }
      window.history.replaceState({}, '', url.toString());
    }
    setActiveSlug(slug);
    loadConfigAndUser(slug);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setLoginError(null);
    try {
      const res = await login(email, password, activeSlug);
      setCurrentUser(res.user);
      setEmail('');
      setPassword('');
    } catch (err: any) {
      setLoginError(err.message || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      setCurrentUser(null);
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-3 border-indigo-600/20 border-t-indigo-600 rounded-full animate-spin"></div>
          <p className="text-xs font-medium text-slate-500 tracking-wide">Resolving portal context...</p>
        </div>
      </div>
    );
  }

  // If user is a verified SUPER_ADMIN and on the admin context, render the Super Admin Console!
  if (currentUser?.role === 'SUPER_ADMIN' && isAdminSlug(activeSlug)) {
    return (
      <SuperAdminDashboard
        currentUser={currentUser}
        onLogout={handleLogout}
        onImpersonateSuccess={(slug) => {
          handleSlugSwitch(slug);
        }}
      />
    );
  }

  // If user is authenticated (as SCHOOL_ADMIN, COUNSELOR, or SUPER_ADMIN viewing a school), render the full Client Dashboard!
  if (currentUser) {
    return (
      <SchoolDashboard
        currentUser={currentUser}
        tenantConfig={tenantConfig}
        activeSlug={activeSlug}
        onLogout={handleLogout}
        onBackToAdmin={currentUser.role === 'SUPER_ADMIN' ? () => handleSlugSwitch(defaultAdminSlug) : undefined}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col surface-canvas text-slate-900 font-sans antialiased relative overflow-hidden">
      {/* Subtle Ambient Background Decoration */}
      <div className="fixed inset-0 dot-pattern-subtle opacity-60 pointer-events-none" />
      <div
        className="fixed -top-40 start-1/2 -translate-x-1/2 w-[780px] h-[360px] rounded-full blur-3xl opacity-15 pointer-events-none"
        style={{ backgroundColor: 'var(--brand-primary, #10457C)' }}
      />

      {/* Top Header Bar (Workspace Switcher only shown in local development) */}
      <header className="relative z-10 glass-panel text-slate-700 text-xs py-2.5 px-4 sm:px-8 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80">
        <div className="flex items-center gap-3">
          <div className="p-1.5 bg-white rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-center">
            <ChilliPagesLogo height={18} className="h-[18px] w-auto" />
          </div>
          {isLocalHost && (
            <>
              <span className="hidden sm:inline-block w-px h-4 bg-slate-200" />
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleSlugSwitch(defaultAdminSlug)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    isAdminSlug(activeSlug)
                      ? 'bg-[#10457C] text-white shadow-xs'
                      : 'bg-slate-100/90 hover:bg-slate-200/80 text-slate-700 border border-slate-200/70'
                  }`}
                >
                  Main Portal
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSlugSwitch(customSlugInput);
                  }}
                  className="flex items-center bg-white border border-slate-200/90 rounded-xl p-0.5 shadow-2xs focus-within:ring-2 focus-within:ring-[#10457C]/15 focus-within:border-[#10457C] transition"
                >
                  <input
                    type="text"
                    value={customSlugInput}
                    onChange={(e) => setCustomSlugInput(e.target.value)}
                    placeholder="Client workspace slug..."
                    className="px-2.5 py-1 bg-transparent text-slate-900 placeholder-slate-400 text-xs focus:outline-none w-36 sm:w-40"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-lg bg-[#10457C] hover:bg-[#0A2B4E] text-white text-[11px] font-bold transition"
                  >
                    Switch
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
        {isLocalHost && (
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100/80 border border-slate-200/70 text-[11px] font-medium text-slate-600">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>Workspace:</span>
              <code className="text-slate-900 font-mono font-semibold">{activeSlug}</code>
            </span>
          </div>
        )}
      </header>

      {/* Main Tenant Container */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center p-4 sm:p-6">
        {error ? (
          <div className="max-w-md w-full bg-white rounded-3xl shadow-bespoke border border-slate-200/90 ring-1 ring-slate-900/[0.03] p-8 text-center animate-in fade-in zoom-in-95">
            <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-4 font-bold text-xl border border-amber-200/70 shadow-xs">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 mb-2 tracking-tight">
              {isAdminSlug(activeSlug) ? 'Portal Connection Error' : 'Client Portal Not Found'}
            </h2>
            <p className="text-xs text-slate-500 mb-6 leading-relaxed">
              {isAdminSlug(activeSlug)
                ? `Unable to connect to the backend API: ${error}. Please verify the backend service is running.`
                : `No active workspace was found for "${activeSlug}". Please verify the workspace URL or contact your administrator.`}
            </p>
            <button
              onClick={() => handleSlugSwitch(defaultAdminSlug)}
              className="w-full py-2.5 px-4 bg-[#10457C] hover:bg-[#0A2B4E] text-white text-xs font-bold rounded-xl shadow-sm transition active:scale-[0.99]"
            >
              Return to Sign In
            </button>
          </div>
        ) : (
          <div className="max-w-[420px] w-full bg-white rounded-3xl shadow-bespoke border border-slate-200/90 ring-1 ring-slate-900/[0.04] overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Brand Top Accent Ribbon */}
            <div
              className="h-1.5 w-full"
              style={{ backgroundColor: 'var(--brand-primary, #10457C)' }}
            />

            {/* Header with White-Label Branding */}
            <div className="px-8 pt-8 pb-6 text-center border-b border-slate-100 bg-gradient-to-b from-slate-50/70 to-white">
              {tenantConfig?.logoUrl ? (
                <div className="inline-flex items-center justify-center p-3 bg-white rounded-2xl border border-slate-200/90 ring-1 ring-slate-900/[0.03] shadow-xs mb-4">
                  <img
                    src={tenantConfig.logoUrl}
                    alt={tenantConfig.dashboardTitle}
                    className="h-12 max-w-[200px] object-contain"
                  />
                </div>
              ) : (
                <div
                  className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4 text-white font-extrabold text-2xl shadow-navy-glow ring-4 ring-white"
                  style={{ backgroundColor: 'var(--brand-primary, #10457C)' }}
                >
                  {tenantConfig?.dashboardTitle?.charAt(0) || 'P'}
                </div>
              )}

              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100/90 border border-slate-200/70 text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-2">
                {isAdminSlug(activeSlug) ? (
                  <>
                    <Shield className="w-3 h-3 text-[#10457C]" />
                    <span>Authorized Access</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 text-[#10457C]" />
                    <span>Dedicated Client Workspace</span>
                  </>
                )}
              </div>

              <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
                {tenantConfig?.dashboardTitle || 'Workspace Sign In'}
              </h1>
              {tenantConfig?.timezone && (
                <p className="text-[11px] text-slate-400 mt-1.5 flex items-center justify-center gap-1.5">
                  <Clock className="w-3 h-3 text-slate-400" />
                  <span>{tenantConfig.timezone}</span>
                </p>
              )}
            </div>

            {/* Content Area: Login Form */}
            <div className="p-8 pt-6">
              <form onSubmit={handleLogin} className="space-y-4">
                {loginError && (
                  <div className="p-3 text-xs bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-start font-medium flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{loginError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5 text-start">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={
                        isAdminSlug(activeSlug)
                          ? undefined
                          : 'team@company.com'
                      }
                      className="w-full ps-10 pe-3.5 py-2.5 text-xs sm:text-sm rounded-xl bg-slate-50/80 border border-slate-200/90 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#10457C]/20 focus:border-[#10457C] text-start transition"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5 text-start">
                    Password
                  </label>
                  <PasswordInput
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    leftIcon={<Lock className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />}
                    className="w-full ps-10 py-2.5 text-xs sm:text-sm rounded-xl bg-slate-50/80 border border-slate-200/90 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#10457C]/20 focus:border-[#10457C] text-start transition"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  style={{ backgroundColor: 'var(--brand-primary, #10457C)' }}
                  className="group w-full py-3 px-4 rounded-xl text-white text-xs sm:text-sm font-bold hover:opacity-95 transition-all shadow-navy-glow disabled:opacity-50 flex items-center justify-center gap-2 mt-3 active:scale-[0.99]"
                >
                  <span>{submitting ? 'Authenticating...' : 'Sign In to Workspace'}</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      <footer className="relative z-10 py-5 text-center text-[11px] text-slate-400 flex flex-col items-center gap-1.5">
        <ChilliPagesLogo height={16} className="h-3.5 w-auto grayscale opacity-45 hover:grayscale-0 hover:opacity-90 transition" />
        <span>Multi-Tenant Lead Follow-Up & Campaign Intelligence Platform</span>
      </footer>
    </div>
  );
}
