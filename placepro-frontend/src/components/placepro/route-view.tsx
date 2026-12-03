"use client";

import type { Route } from "@/types";
import { canVisit } from "@/lib/placepro/routing";
import { useAppStore } from "@/lib/placepro/store";
import { EmptyState } from "@/components/placepro/shared/states";
import { FileQuestion } from "lucide-react";

import ImportWorkflow from "@/components/placepro/trainer/import-workflow";
import CompanyMatchingPage from "@/components/placepro/trainer/company-matching-page";
import TrainerDashboard from "@/components/placepro/trainer/trainer-dashboard";
import StudentDashboard from "@/components/placepro/student/student-dashboard";
import MyProfilePage from "@/components/placepro/student/my-profile-page";
import BatchesPage from "@/components/placepro/trainer/batches-page";
import EvaluationStudentsPage from "@/components/placepro/evaluation/evaluation-students-page";
import EvaluationStudentProfile from "@/components/placepro/evaluation/evaluation-student-profile";
import EvaluationAssessmentsPage from "@/components/placepro/evaluation/evaluation-assessments-page";
import EvaluationPerformancePage from "@/components/placepro/evaluation/evaluation-performance-page";

/* ------------------------------------------------------------------ */
/* RouteView — resolves the in-app route to a portal screen            */
/* ------------------------------------------------------------------ */

export default function RouteView({ route }: { route: Route }) {
  const user = useAppStore((s) => s.user);
  if (!user || !canVisit(user.role, route.page)) return null;

  switch (route.page) {
    /* shared */
    case "dashboard":
      return user.role === "trainer" ? <TrainerDashboard /> : <StudentDashboard />;

    /* trainer portal */
    case "students":
      return <EvaluationStudentsPage />;
    case "student-profile":
      return <EvaluationStudentProfile />;
    case "batches":
      return <BatchesPage />;
    case "batch-create":
      return <BatchesPage initialAddOpen />;
    case "assessments":
      return <EvaluationAssessmentsPage />;
    case "import":
      return <ImportWorkflow />;
    case "matching":
      return <CompanyMatchingPage />;

    /* student portal */
    case "my-performance":
      return <EvaluationPerformancePage />;
    case "my-profile":
      return <MyProfilePage />;
    default:
      return (
        <EmptyState
          icon={FileQuestion}
          title="Page not found"
          description="This screen does not exist in the current build."
        />
      );
  }
}
