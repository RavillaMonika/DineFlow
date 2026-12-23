import { useEffect, useState } from 'react';
import { ShieldCheck, ChefHat, ArrowLeft, Lock } from 'lucide-react';
import { dineflowApi, setRoleToken } from '../api/dineflowApi.js';

export default function StaffAuthGate({ role, onAuthenticated, onBack }) {
  const isAdmin = role === 'admin';
  const [statusLoading, setStatusLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [username, setUsername] = useState(isAdmin ? 'Admin' : 'Kitchen Staff');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setStatusLoading(true);
    setError('');
    dineflowApi
      .getAuthStatus()
      .then((status) => {
        if (!active) return;
        const roleInfo = status?.[role];
        setNeedsSetup(Boolean(roleInfo?.needsSetup));
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [role]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const clean = passcode.trim();
    if (needsSetup) {
      if (clean.length < 6) {
        setError('Passcode must be at least 6 characters.');
        return;
      }
      if (clean !== confirmPasscode.trim()) {
        setError('Passcodes do not match.');
        return;
      }
    } else if (!clean) {
      setError('Enter your passcode to continue.');
      return;
    }

    setSubmitting(true);
    try {
      const res = needsSetup
        ? await dineflowApi.bootstrapStaff({ role, passcode: clean, username: username.trim() })
        : await dineflowApi.loginStaff({ role, passcode: clean });
      setRoleToken(role, res.token);
      setPasscode('');
      setConfirmPasscode('');
      onAuthenticated({ token: res.token, user: res.user });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const darkTheme = !isAdmin;
  const Icon = isAdmin ? ShieldCheck : ChefHat;

  return (
    <div
      className={`min-h-screen flex items-center justify-center px-4 py-10 ${
        darkTheme ? 'bg-[#0F172A] text-slate-100' : 'bg-[#F8FAFC] text-[#0F172A]'
      }`}
    >
      <div
        className={`w-full max-w-md rounded-xl border p-7 ${
          darkTheme
            ? 'border-slate-700 bg-[#1E293B]'
            : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                darkTheme
                  ? 'bg-amber-500/15 text-amber-400'
                  : 'bg-slate-900 text-white'
              }`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold">
                {isAdmin ? 'Admin Sign In' : 'Kitchen Sign In'}
              </h1>
              <p className={`text-xs ${darkTheme ? 'text-slate-400' : 'text-slate-500'}`}>
                {needsSetup
                  ? `First-run ${isAdmin ? 'admin' : 'kitchen'} passcode setup`
                  : isAdmin
                  ? 'Protected restaurant management console'
                  : 'Live kitchen display access (prep data only)'}
              </p>
            </div>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                darkTheme
                  ? 'border-slate-600 text-slate-200 hover:bg-slate-700 hover:text-white'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </button>
          )}
        </div>

        {statusLoading ? (
          <div className={`mt-8 h-32 animate-pulse rounded-lg ${darkTheme ? 'bg-slate-800' : 'bg-slate-100'}`} />
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {needsSetup && (
              <>
                <p
                  className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                    darkTheme
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  Set a private passcode (6+ characters) to lock this {isAdmin ? 'Admin' : 'Kitchen'} dashboard. It is securely hashed and stored on the server.
                </p>
                <div>
                  <label
                    htmlFor={`setup-user-${role}`}
                    className={`block text-xs font-medium ${darkTheme ? 'text-slate-300' : 'text-slate-700'}`}
                  >
                    Display Name
                  </label>
                  <input
                    id={`setup-user-${role}`}
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className={`mt-1.5 min-h-[42px] w-full rounded-lg border px-3 text-sm ${
                      darkTheme
                        ? 'border-slate-600 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-900'
                    }`}
                  />
                </div>
              </>
            )}

            <div>
              <label
                htmlFor={`passcode-${role}`}
                className={`block text-xs font-medium ${darkTheme ? 'text-slate-300' : 'text-slate-700'}`}
              >
                {needsSetup ? 'Create Passcode' : 'Passcode'}
              </label>
              <div className="relative mt-1.5">
                <Lock
                  className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${
                    darkTheme ? 'text-slate-500' : 'text-slate-400'
                  }`}
                />
                <input
                  id={`passcode-${role}`}
                  type="password"
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder={needsSetup ? 'At least 6 characters' : 'Enter passcode'}
                  className={`min-h-[42px] w-full rounded-lg border pl-9 pr-3 text-sm ${
                    darkTheme
                      ? 'border-slate-600 bg-slate-900 text-white placeholder:text-slate-500'
                      : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>
            </div>

            {needsSetup && (
              <div>
                <label
                  htmlFor={`confirm-passcode-${role}`}
                  className={`block text-xs font-medium ${darkTheme ? 'text-slate-300' : 'text-slate-700'}`}
                >
                  Confirm Passcode
                </label>
                <input
                  id={`confirm-passcode-${role}`}
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Re-enter passcode"
                  className={`mt-1.5 min-h-[42px] w-full rounded-lg border px-3 text-sm ${
                    darkTheme
                      ? 'border-slate-600 bg-slate-900 text-white placeholder:text-slate-500'
                      : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>
            )}

            {error && (
              <p className={`text-xs font-medium ${darkTheme ? 'text-red-300' : 'text-red-700'}`}>
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={`min-h-[44px] w-full rounded-lg px-4 py-2.5 text-sm font-medium transition-colors disabled:opacity-60 ${
                darkTheme
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {submitting
                ? needsSetup
                  ? 'Saving...'
                  : 'Signing in...'
                : needsSetup
                ? `Set Up & Open ${isAdmin ? 'Admin' : 'Kitchen'}`
                : `Sign In to ${isAdmin ? 'Admin' : 'Kitchen'}`}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
