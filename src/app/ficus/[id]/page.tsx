import { Suspense } from "react";
import { FicusHeader } from "../header";
import { PlantPage } from "./plant-page";

export default function FicusPlantPage() {
  return (
    <Suspense fallback={<FicusHeader title="Plant" back={{ href: "/ficus", label: "Back to plants" }} />}>
      <PlantPage />
    </Suspense>
  );
}
