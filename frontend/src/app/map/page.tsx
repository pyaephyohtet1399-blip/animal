import type { Metadata } from "next";

import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { MapContent } from "./map-content";

export const metadata: Metadata = {
  title: "Risk Map",
  description: "Disease-risk map of villages across the district.",
};

export default function MapPage() {
  return (
    <ProtectedRoute>
      <MapContent />
    </ProtectedRoute>
  );
}
