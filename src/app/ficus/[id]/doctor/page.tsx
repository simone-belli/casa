import type { Metadata } from "next";
import { Suspense } from "react";
import { FicusHeader } from "../../header";
import { DoctorView } from "./doctor-view";

export const metadata: Metadata = { title: "Plant doctor" };

export default function DoctorPage() {
  return (
    <Suspense fallback={<FicusHeader title="Plant doctor" back={{ href: "/ficus", label: "Back to plants" }} />}>
      <DoctorView />
    </Suspense>
  );
}
