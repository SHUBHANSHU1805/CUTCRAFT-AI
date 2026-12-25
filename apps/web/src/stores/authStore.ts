import { create } from 'zustand';
import type { UserDTO } from '@cutcraft/shared';
import { apiRequest, getStoredToken, setStoredToken } from '../lib/api';

interface AuthState {
  user: UserDTO | null;
  token: string | null;
  loading: boolean;
  initialized: boolean;
  error: string | null;
  hydrate: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: getStoredToken(),
  loading: false,
  initialized: false,
  error: null,

  hydrate: async () => {
    const token = getStoredToken();
    if (!token) {
      set({ initialized: true, user: null, token: null });
      return;
    }
    try {
      const user = await apiRequest<UserDTO>('/auth/me');
      set({ user, token, initialized: true, error: null });
    } catch {
      setStoredToken(null);
      set({ user: null, token: null, initialized: true });
    }
  },

  login: async (email, password) => {
    set({ loading: true, error: null });
    try {
      const data = await apiRequest<{ token: string; user: UserDTO }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setStoredToken(data.token);
      set({ user: data.user, token: data.token, loading: false, initialized: true });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to sign in',
      });
      throw err;
    }
  },

  register: async (name, email, password) => {
    set({ loading: true, error: null });
    try {
      const data = await apiRequest<{ token: string; user: UserDTO }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      setStoredToken(data.token);
      set({ user: data.user, token: data.token, loading: false, initialized: true });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to create account',
      });
      throw err;
    }
  },

  logout: () => {
    setStoredToken(null);
    set({ user: null, token: null, error: null });
  },

  clearError: () => set({ error: null }),
}));
