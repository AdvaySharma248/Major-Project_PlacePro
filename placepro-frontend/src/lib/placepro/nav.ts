import { Building2, CirclePlus, ClipboardList, FileSpreadsheet, GraduationCap, LayoutDashboard, Settings, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import type { Page, Role } from "@/types";

export interface NavItem {
  label: string;
  page: Page;
  icon: LucideIcon;
  children?: NavItem[];
}

export const ROLE_NAV: Record<Role, NavItem[]> = {
  trainer: [
    { label: "Dashboard", page: "dashboard", icon: LayoutDashboard },
    { label: "My Batches", page: "batches", icon: GraduationCap, children: [
      { label: "Add Batch", page: "batch-create", icon: CirclePlus },
      { label: "Assigned Batches", page: "batches", icon: GraduationCap },
      { label: "Sections & Students", page: "students", icon: UsersRound },
    ] },
    { label: "Students", page: "students", icon: UsersRound },
    { label: "Assessments", page: "assessments", icon: ClipboardList },
    { label: "Import Results", page: "import", icon: FileSpreadsheet },
    { label: "Company Matching", page: "matching", icon: Building2 },
  ],
  student: [
    { label: "Dashboard", page: "dashboard", icon: LayoutDashboard },
    { label: "Profile", page: "my-profile", icon: UserRound },
    { label: "Assessment Results", page: "my-performance", icon: ClipboardList },
  ],
};

export const FOOTER_NAV: { label: string; icon: LucideIcon; dialog: "help" | "settings" }[] = [
  { label: "Settings", icon: Settings, dialog: "settings" },
];
