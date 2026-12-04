import type { Assessment, Batch, Company, EvaluationDomain, MatchResult, SessionUser, Skill, Student } from "@/types";
import { logger } from "@/lib/logger";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:5000/api/v1").replace(/\/$/, "");

export type ApiErrorDetail = { field?: string; message: string; section?: string; count?: number; batchId?: string };
export class ApiError extends Error {
  constructor(message: string, public status: number, public details: ApiErrorDetail[] = []) { super(message); }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = init.method ?? "GET";
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      credentials: "include", ...init,
      headers: { ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...init.headers },
    });
    if (response.status === 204) return undefined as T;
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(body?.error?.message ?? "Request failed", response.status, Array.isArray(body?.error?.details) ? body.error.details : []);
    return body as T;
  } catch (error) {
    logger.error("api.request_failed", error, { method, path, status: error instanceof ApiError ? error.status : undefined });
    throw error;
  }
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const pageItems = <T>(value: { items: T[] } | T[]) => Array.isArray(value) ? value : value.items;
const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== "") search.set(key, String(value)); });
  return search.size ? `?${search.toString()}` : "";
};

export type Paginated<T> = { items: T[]; page: number; pageSize: number; total: number };
export type BatchStats = {
  batchId: string; studentCount: number; prCount: number; nprCount: number; averageCgpa: number;
  domains: { label: string; value: number }[]; top: Student[]; sectionCounts: { section: string; count: number }[];
};
export type DashboardData = {
  role: "trainer" | "student"; totalStudents?: number; prCount?: number; nprCount?: number;
  assessmentsConducted?: number; assessmentCount?: number; student?: Student;
  skillPerformance?: { id: string; label: string; score: number; students?: number }[];
  performanceTrend?: { id?: string; label?: string; date: string; score: number; students?: number }[];
  sectionDistribution?: { batchId: string; batchName: string; section: string; count: number }[];
  topStudents?: { id: string; name: string; rollNumber: string; section: string; average: number; prStatus: "PR" | "NPR" }[];
  recentAssessments?: {
    id: string; name: string; date: string; batch?: string; evaluatedCount?: number;
    marks?: number; maxMarks?: number; percentage?: number;
  }[];
};
export type StudentAssessment = {
  assessmentId: string; name: string; type: "exam"; date: string; marks: number; maxMarks: number; percentage: number;
};
export type ImportPreview = {
  importId: string; fileName?: string; rowCount?: number; columnCount?: number; headers?: string[]; sampleRows?: string[][]; issues?: unknown[];
};
export type AssignmentCandidate = {
  id: string; rollNumber: string; name: string; batch: string; section: string;
  reason: "missing-section" | "legacy-batch-name";
};

export const api = {
  changePassword: (currentPassword: string, newPassword: string) => request<{ user: SessionUser }>("/auth/change-password", json("POST", { currentPassword, newPassword })),
  login: (email: string, password: string) => request<{ user: SessionUser }>("/auth/login", json("POST", { email, password })),
  me: () => request<{ user: SessionUser }>("/auth/me"),
  logout: () => request<void>("/auth/logout", json("POST")),
  dashboard: () => request<DashboardData>("/dashboard"),
  students: () => request<Paginated<Student>>("/students?page=1&pageSize=100"),
  createStudent: (payload: { name: string; email: string; rollNumber: string; batchId: string; section: string; cgpa?: number }) =>
    request<Student>("/students", json("POST", payload)),
  listStudents: (params: { batchId?: string; page?: number; pageSize?: number; q?: string; section?: string; prStatus?: string; domainId?: string; sort?: string }) =>
    request<Paginated<Student>>(`/students${qs(params)}`),
  student: (id: string) => request<Student>(`/students/${encodeURIComponent(id)}`),
  studentAssessments: (id: string) => request<Paginated<StudentAssessment>>(`/students/${encodeURIComponent(id)}/assessments`),
  myStudent: () => request<Student>("/me/student"),
  myAssessments: () => request<Paginated<StudentAssessment>>("/me/assessments"),
  assessments: async () => pageItems(await request<{ items: Assessment[] }>("/assessments?pageSize=100")),
  assessment: (id: string) => request<Assessment>(`/assessments/${encodeURIComponent(id)}`),
  previewImport: (form: FormData) => request<ImportPreview>("/assessment-imports/preview", { method: "POST", body: form }),
  confirmImport: (id: string, payload: unknown) => request<Assessment>(`/assessment-imports/${encodeURIComponent(id)}/confirm`, json("POST", payload)),
  companies: async () => pageItems(await request<{ items: Company[] }>("/companies?pageSize=100")),
  company: (id: string) => request<Company>(`/companies/${encodeURIComponent(id)}`),
  createCompany: (payload: Omit<Company, "id"> | Company) => request<Company>("/companies", json("POST", payload)),
  updateCompany: (id: string, payload: Partial<Company>) => request<Company>(`/companies/${encodeURIComponent(id)}`, json("PATCH", payload)),
  companyMatches: (id: string, payload: unknown) =>
    request<{ items: MatchResult[]; page: number; pageSize: number; total: number; company: Company; requiresBatchConfiguration: boolean; matchingVersion: string }>(`/companies/${encodeURIComponent(id)}/matches`, json("POST", payload)),
  exportCompanyShortlist: (id: string, payload: unknown) =>
    request<{ csv: string; fileName: string; rowCount: number }>(`/companies/${encodeURIComponent(id)}/shortlist-export`, json("POST", payload)),
  batches: () => request<Batch[]>("/batches"),
  allBatches: () => request<Batch[]>("/batches?scope=all"),
  listBatches: async (params: { status?: "active" | "archived" } = {}) => pageItems(await request<Batch[] | { items: Batch[] }>(`/batches${qs(params)}`)),
  createBatch: (payload: { name: string; startYear: number; endYear: number; sections: string[] }) =>
    request<Batch>("/batches", json("POST", payload)),
  batch: (id: string) => request<Batch>(`/batches/${encodeURIComponent(id)}`),
  batchStats: (id: string) => request<BatchStats>(`/batches/${encodeURIComponent(id)}/stats`),
  assignmentCandidates: (id: string) => request<AssignmentCandidate[]>(`/batches/${encodeURIComponent(id)}/assignment-candidates`),
  assignStudents: (id: string, studentIds: string[], section: string) =>
    request<{ assigned: number; batchId: string; section: string }>(`/batches/${encodeURIComponent(id)}/assign-students`, json("POST", { studentIds, section })),
  assignBatch: (id: string) => request<{ batchId: string; assigned: true }>(`/batches/${encodeURIComponent(id)}/assign`, json("POST")),
  domains: () => request<EvaluationDomain[]>("/domains"),
  skills: () => request<Skill[]>("/skills"),
  listSkills: async (params: { active?: boolean } = {}) => pageItems(await request<Skill[] | { items: Skill[] }>(`/skills${qs(params)}`)),
};
