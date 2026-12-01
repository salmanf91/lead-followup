'use client';

import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, Copy, Check, KeyRound } from 'lucide-react';
import { TenantUser } from '../../types';
import { getSchoolCounselors, createSchoolCounselor, updateSchoolCounselor } from '../../lib/api';
import PasswordInput from '../common/PasswordInput';

interface CounselorManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  tenantId?: string;
}

export default function CounselorManagementModal({ isOpen, onClose, tenantId }: CounselorManagementModalProps) {
  const [counselors, setCounselors] = useState<TenantUser[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Form
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // View password & reset state
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resetPassValue, setResetPassValue] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    loadCounselors();
  }, [isOpen, tenantId]);

  const loadCounselors = () => {
    setLoading(true);
    getSchoolCounselors(tenantId)
      .then((users) => setCounselors(users || []))
      .catch((err) => setError(err.message || 'Failed to load counselors'))
      .finally(() => setLoading(false));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !password) {
      setFormError('Name, email, and password are required');
      return;
    }

    setSaving(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      await createSchoolCounselor({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        ...(tenantId ? { tenantId } : {}),
      });

      setName('');
      setEmail('');
      setPassword('');
      setFormSuccess('Account created successfully');
      loadCounselors();
      setTimeout(() => setFormSuccess(null), 3500);
    } catch (err: any) {
      setFormError(err.message || 'Failed to create account');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (id: string, currentActive: boolean) => {
    try {
      await updateSchoolCounselor(id, { is_active: !currentActive, ...(tenantId ? { tenantId } : {}) });
      loadCounselors();
    } catch (err: any) {
      alert(err.message || 'Failed to update account status');
    }
  };

  const handleResetPassword = async (id: string) => {
    if (!resetPassValue || resetPassValue.length < 6) {
      alert('Password must be at least 6 characters');
      return;
    }
    try {
      await updateSchoolCounselor(id, { password: resetPassValue, ...(tenantId ? { tenantId } : {}) });
      setResettingId(null);
      setResetPassValue('');
      setRevealedIds((prev) => ({ ...prev, [id]: true }));
      loadCounselors();
    } catch (err: any) {
      alert(err.message || 'Failed to reset password');
    }
  };

  const handleCopy = async (id: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl p-6 relative">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Team Account Management</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage team logins, permissions, and viewable credentials for this workspace.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="py-4 space-y-5 text-xs max-h-[70vh] overflow-y-auto">
          {/* Add Counselor Form */}
          <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
            <h4 className="font-bold text-slate-800 text-xs mb-3">Add Team Member</h4>
            {formSuccess && (
              <div className="mb-2 p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 font-medium">
                {formSuccess}
              </div>
            )}
            {formError && (
              <div className="mb-2 p-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 font-medium">
                {formError}
              </div>
            )}
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Sara Al-Otaibi"
                    className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="team@company.com"
                    className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Password</label>
                <PasswordInput
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                />
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={saving || !name.trim() || !email.trim() || !password}
                  className="px-4 py-1.5 rounded-xl text-xs font-bold text-white bg-[#10457C] hover:bg-[#0A2B4E] disabled:opacity-50 transition shadow-xs"
                >
                  {saving ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>

          {resettingId && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-700 shrink-0" />
              <PasswordInput
                wrapperClassName="flex-1"
                value={resetPassValue}
                onChange={(e) => setResetPassValue(e.target.value)}
                placeholder="New password (min 6 chars)"
                className="w-full text-xs rounded-lg border border-amber-300 bg-white py-1.5 px-2.5 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleResetPassword(resettingId)}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-semibold"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  setResettingId(null);
                  setResetPassValue('');
                }}
                className="px-2 py-1.5 text-slate-600"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Counselors List */}
          <div>
            <h4 className="font-bold text-slate-800 text-xs mb-2">Active Team Accounts</h4>
            {loading ? (
              <div className="py-6 text-center text-slate-400">Loading team accounts...</div>
            ) : error ? (
              <div className="p-3 bg-rose-50 text-rose-700 rounded-lg">{error}</div>
            ) : counselors.length === 0 ? (
              <div className="p-4 bg-slate-50 text-slate-500 text-center rounded-lg">
                No team accounts registered yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {counselors.map((c) => {
                  const isRevealed = Boolean(revealedIds[c.id]);
                  return (
                    <div key={c.id} className="p-3 bg-white flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900">{c.name}</div>
                        <div className="text-slate-500 text-[11px] font-mono">{c.email}</div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {c.visible_password ? (
                          <div className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg px-2 py-1 font-mono text-[11px]">
                            <span>{isRevealed ? c.visible_password : '••••••••'}</span>
                            <button
                              type="button"
                              onClick={() => setRevealedIds((p) => ({ ...p, [c.id]: !p[c.id] }))}
                              className="p-0.5 text-slate-500 hover:text-[#10457C]"
                              title={isRevealed ? 'Hide password' : 'View password'}
                            >
                              {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(c.id, c.visible_password!)}
                              className="p-0.5 text-slate-500 hover:text-emerald-600"
                              title="Copy password"
                            >
                              {copiedId === c.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic">Reset to view pass</span>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setResettingId(c.id);
                            setResetPassValue('');
                          }}
                          className="text-[11px] font-medium text-slate-600 hover:text-[#10457C] px-2 py-1 rounded hover:bg-slate-100 transition"
                        >
                          Reset
                        </button>

                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            c.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {c.is_active ? 'Active' : 'Inactive'}
                        </span>
                        <button
                          onClick={() => handleToggleActive(c.id, c.is_active)}
                          className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 px-2 py-1 rounded hover:bg-indigo-50 transition"
                        >
                          {c.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-200">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
