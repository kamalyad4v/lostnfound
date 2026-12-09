"use client";

import { AuthGuard } from "@/components/layout/auth-guard";
import { ReportWizard } from "@/components/forms/report-wizard";

export default function NewFoundItemPage() {
  return (
    <AuthGuard>
      <ReportWizard type="found" />
    </AuthGuard>
  );
}
