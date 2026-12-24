import { create } from 'zustand';
import { createId } from '@/src/lib/utils/id';

interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface UiState {
  theme: 'light' | 'dark';
  toasts: ToastItem[];
  fontLibraryVersion: number;
  initTheme: () => void;
  toggleTheme: () => void;
  toast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  bumpFontLibraryVersion: () => void;
}

const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const useUiStore = create<UiState>((set, get) => ({
  theme: 'light',
  toasts: [],
  fontLibraryVersion: 0,

  initTheme: () => {
    let saved: 'light' | 'dark' | null = null;
    try {
      saved = localStorage.getItem('certicraft-theme') as 'light' | 'dark' | null;
    } catch {
      saved = null;
    }
    const mode = saved === 'dark' ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', mode === 'dark');
    set({ theme: mode });
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('certicraft-theme', next);
    } catch {
      // Ignore storage restriction in private/sandboxed browsing modes
    }
    document.documentElement.classList.toggle('dark', next === 'dark');
    set({ theme: next });
  },

  toast: (message, tone = 'info') => {
    const id = createId();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone }] }));
    const timer = setTimeout(() => {
      toastTimers.delete(id);
      get().dismissToast(id);
    }, 3600);
    toastTimers.set(id, timer);
  },

  dismissToast: (id) => {
    const existing = toastTimers.get(id);
    if (existing !== undefined) {
      clearTimeout(existing);
      toastTimers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  bumpFontLibraryVersion: () => {
    set((s) => ({ fontLibraryVersion: s.fontLibraryVersion + 1 }));
  },
}));
