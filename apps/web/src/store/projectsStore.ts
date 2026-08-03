import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Project } from '@ainvestor/shared';
import { client } from '@/services';
import type { CreateProjectInput } from '@/services/client';
import { tl } from '@/i18n';

interface ProjectsState {
  projects: Project[];
  loading: boolean;
  error: string;
  load: () => Promise<void>;
  create: (input: CreateProjectInput) => Promise<Project>;
  rename: (id: string, name: string) => Promise<void>;
  delete: (id: string) => Promise<void>;
}

export const useProjectsStore = create<ProjectsState>()(
  immer((set) => ({
    projects: [],
    loading: false,
    error: '',

    load: async () => {
      set((s) => {
        s.loading = true;
        s.error = '';
      });
      try {
        const projects = await client.listProjects();
        set((s) => {
          s.projects = projects;
        });
      } catch {
        set((s) => {
          s.error = tl('errors.loadProjects');
        });
      } finally {
        set((s) => {
          s.loading = false;
        });
      }
    },

    create: async (input) => {
      const p = await client.createProject(input);
      set((s) => {
        s.projects.unshift(p);
      });
      return p;
    },

    rename: async (id, name) => {
      const p = await client.renameProject(id, name);
      set((s) => {
        const idx = s.projects.findIndex((x) => x.id === id);
        if (idx >= 0) s.projects[idx] = p;
      });
    },

    delete: async (id) => {
      await client.deleteProject(id);
      set((s) => {
        s.projects = s.projects.filter((p) => p.id !== id);
      });
    },
  })),
);
