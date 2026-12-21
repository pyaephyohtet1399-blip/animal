import type { Metadata } from "next";

import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AnalyticsContent } from "./analytics-content";

export const metadata: Metadata = {
  title: "AI Analytics",
  description:
    "Disease risk scores, data anomalies, population forecasts and the Burmese AI assistant.",
};

export default function AnalyticsPage() {
  return (
    <ProtectedRoute>
      <AnalyticsContent />
    </ProtectedRoute>
  );
}
