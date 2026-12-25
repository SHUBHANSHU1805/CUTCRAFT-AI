import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Scissors, AlertCircle } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate();
  const { login, register, loading, error, clearError } = useAuthStore();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const isRegister = mode === 'register';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (isRegister) {
        await register(name, email, password);
      } else {
        await login(email, password);
      }
      navigate('/dashboard');
    } catch {
      // Error state is handled by authStore
    }
  };

  return (
    <div className="min-h-screen bg-studio-bg flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-studio-panel border border-studio-border rounded-xl p-7 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-studio-accent/20 border border-studio-accent/40 flex items-center justify-center text-studio-accent">
            <Scissors className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">CUTCRAFT AI</h1>
            <p className="text-xs text-studio-muted">Describe your vision. Watch your timeline come to life.</p>
          </div>
        </div>

        <h2 className="text-xl font-semibold mb-1">{isRegister ? 'Create your account' : 'Sign in to your studio'}</h2>
        <p className="text-sm text-studio-muted mb-5">
          {isRegister ? 'Start editing video with an AI-native timeline.' : 'Welcome back. Pick up where you left off.'}
        </p>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-studio-danger/40 bg-studio-danger/10 p-3 text-xs text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isRegister && (
            <div>
              <label className="block text-xs font-medium text-studio-muted mb-1.5">Full name</label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full rounded-lg bg-studio-surface border border-studio-border px-3 py-2 text-sm focus:outline-none focus:border-studio-accent"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-studio-muted mb-1.5">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@studio.com"
              className="w-full rounded-lg bg-studio-surface border border-studio-border px-3 py-2 text-sm focus:outline-none focus:border-studio-accent"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-studio-muted mb-1.5">Password</label>
            <input
              type="password"
              required
              minLength={isRegister ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isRegister ? 'Minimum 8 characters' : '••••••••'}
              className="w-full rounded-lg bg-studio-surface border border-studio-border px-3 py-2 text-sm focus:outline-none focus:border-studio-accent"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-studio-accent hover:bg-studio-accent-hover disabled:opacity-50 py-2.5 text-sm font-medium text-white transition-colors"
          >
            {loading ? 'Please wait...' : isRegister ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <div className="mt-5 text-center text-xs text-studio-muted">
          {isRegister ? (
            <>
              Already have an account?{' '}
              <Link to="/login" onClick={clearError} className="text-studio-accent hover:underline">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New to CUTCRAFT AI?{' '}
              <Link to="/register" onClick={clearError} className="text-studio-accent hover:underline">
                Create an account
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
