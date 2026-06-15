import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { User } from '@ainvestor/shared';
import { client } from '@/services';
import type { LoginInput, RegisterInput } from '@/services/client';

interface AppState {
  user: User | null;
  booted: boolean;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  boot: () => void;
  setUser: (user: User) => void;
}

export const useAppStore = create<AppState>()(
  immer((set) => ({
    user: client.getCurrentUser(),
    booted: false,

    boot: () =>
      set((s) => {
        s.user = client.getCurrentUser();
        s.booted = true;
      }),

    login: async (input) => {
      const user = await client.login(input);
      set((s) => {
        s.user = user;
      });
    },

    register: async (input) => {
      const user = await client.register(input);
      set((s) => {
        s.user = user;
      });
    },

    logout: async () => {
      await client.logout();
      set((s) => {
        s.user = null;
      });
    },

    setUser: (user) =>
      set((s) => {
        s.user = user;
      }),
  })),
);
