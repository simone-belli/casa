import type { Metadata } from "next";
import { ui } from "@/components/ui";
import { FicusHeader } from "../header";
import { AddPlant } from "./add-plant";

export const metadata: Metadata = { title: "Add a plant" };

export default function NewPlantPage() {
  return (
    <>
      <FicusHeader title="Add a plant" back={{ href: "/ficus", label: "Back to plants" }} />
      <main className={ui.page}>
        <AddPlant />
      </main>
    </>
  );
}
