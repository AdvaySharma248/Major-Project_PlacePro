"use client";

import { create } from "zustand";
import type { Assessment, Batch, Company, EvaluationDomain, ImportedSource, Page, Route, SessionUser, Skill, Student } from "@/types";
import { api, ApiError, type DashboardData } from "./api";
import { canVisit, pushNavigation, routeHref } from "./routing";
import { logger } from "@/lib/logger";

interface AppState {
  user: SessionUser | null;
  route: Route;
  sidebarPinned: boolean;
  uiDialog: "help" | "settings" | null;
  skills: Skill[];
  domains: EvaluationDomain[];
  companies: Company[];
  batches: Batch[];
  assessments: Assessment[];
  importedSources: ImportedSource[];
  students: Student[];
  dashboard: DashboardData | null;
  isRefreshing: boolean;
  dataError: string | null;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  restoreSession: () => Promise<void>;
  refreshData: () => Promise<void>;
  navigate: (page: Page, params?: Record<string, string>) => void;
  setSidebarPinned: (pinned: boolean) => void;
  openDialog: (dialog: "help" | "settings") => void;
  closeDialog: () => void;
  addCompany: (company: Omit<Company, "id"> | Company) => Promise<Company>;
  updateCompany: (id: string, patch: Partial<Company>) => Promise<Company>;
  addBatch: (payload: { name: string; startYear: number; endYear: number; sections: string[] }) => Promise<Batch>;
  importAssessment: (assessment: Assessment, source: ImportedSource) => void;
}

export const useAppStore = create<AppState>((set) => ({
  user: null,
  route: { page: "dashboard" },
  sidebarPinned: true,
  uiDialog: null,
  skills: [],
  domains: [],
  companies: [],
  batches: [],
  assessments: [],
  importedSources: [],
  students: [],
  dashboard: null,
  isRefreshing: false,
  dataError: null,

  login: async (email, password) => {
    try {
      const { user } = await api.login(email, password);
      set({ user });
      await useAppStore.getState().refreshData();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Sign-in failed. Please try again." };
    }
  },
  logout: async () => {
    try { await api.logout(); } catch { /* local session still clears */ }
    set({ user: null, route: { page: "dashboard" }, students: [], assessments: [], skills: [], domains: [], batches: [], companies: [], dashboard: null });
  },
  restoreSession: async () => {
    try {
      const { user } = await api.me();
      set({ user });
      await useAppStore.getState().refreshData();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) logger.warn("session.restore_failed", { error: error instanceof Error ? error.message : String(error) });
      set({ user: null });
    }
  },
  refreshData: async () => {
    const user = useAppStore.getState().user;
    if (!user || user.mustChangePassword) return;
    set({ isRefreshing: true, dataError: null });
    try {
      if (user.role === "student") {
        const [student, assessmentResponse, skills, domains, dashboard] = await Promise.all([
          api.myStudent(), api.myAssessments(), api.skills(), api.domains(), api.dashboard(),
        ]);
        const assessments: Assessment[] = assessmentResponse.items.map((item) => ({
          id: item.assessmentId, name: item.name, type: "exam", batch: student.batch, date: item.date,
          uploadedBy: "", reviewed: true,
          results: [{ studentId: student.id, marks: item.marks, maxMarks: item.maxMarks, percentage: item.percentage }],
        }));
        set({ students: [student], assessments, skills, domains, companies: [], batches: [], dashboard, isRefreshing: false });
        return;
      }
      const [studentsResponse, assessments, companies, batches, skills, dashboard, domains] = await Promise.all([
        api.students(), api.assessments(), api.companies(), api.batches(), api.skills(), api.dashboard(), api.domains(),
      ]);
      set({
        students: studentsResponse.items,
        assessments: assessments.map((item) => ({ ...item, results: item.results ?? [], uploadedBy: typeof item.uploadedBy === "object" ? (item.uploadedBy as { name: string }).name : item.uploadedBy })),
        companies, batches, skills, domains, dashboard, isRefreshing: false,
      });
    } catch (error) {
      logger.error("data.refresh_failed", error, { role: user.role });
      set({ isRefreshing: false, dataError: error instanceof Error ? error.message : "Unable to load current data." });
    }
  },
  navigate: (page, params) => {
    const user = useAppStore.getState().user;
    if (user && canVisit(user.role, page)) pushNavigation(routeHref(user.role, page, params));
  },
  setSidebarPinned: (pinned) => set({ sidebarPinned: pinned }),
  openDialog: (dialog) => set({ uiDialog: dialog }),
  closeDialog: () => set({ uiDialog: null }),
  addCompany: async (company) => {
    const created = await api.createCompany(company);
    set((state) => ({ companies: [created, ...state.companies] }));
    return created;
  },
  updateCompany: async (id, company) => {
    const updated = await api.updateCompany(id, company);
    set((state) => ({ companies: state.companies.map((item) => item.id === id ? updated : item) }));
    return updated;
  },
  addBatch: async (payload) => {
    const created = await api.createBatch(payload);
    set((state) => ({ batches: [...state.batches, created].sort((a, b) => a.name.localeCompare(b.name)) }));
    return created;
  },
  importAssessment: (assessment, source) => set((state) => ({
    assessments: [assessment, ...state.assessments],
    importedSources: [source, ...state.importedSources],
  })),
}));

export function routeLabels(route: Route, role: SessionUser["role"]): string[] {
  const trainer: Partial<Record<Page, string[]>> = {
    dashboard: ["Trainer Portal", "Dashboard"], "batch-create": ["Trainer Portal", "My Batches", "Add Batch"],
    batches: ["Trainer Portal", "My Batches", "Assigned Batches"],
    students: ["Trainer Portal", "Students"], "student-profile": ["Trainer Portal", "Students", "Profile"],
    assessments: ["Trainer Portal", "Assessments"], import: ["Trainer Portal", "Import Results"],
    matching: ["Trainer Portal", "Company Matching"],
  };
  const student: Partial<Record<Page, string[]>> = {
    dashboard: ["Student Portal", "Dashboard"], "my-profile": ["Student Portal", "Profile"],
    "my-performance": ["Student Portal", "Assessment Results"],
  };
  return (role === "trainer" ? trainer : student)[route.page] ?? ["PlacePro"];
}
