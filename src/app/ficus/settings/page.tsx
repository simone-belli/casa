import type { Metadata } from "next";
import { ui } from "@/components/ui";
import { FicusHeader } from "../header";
import { FicusSettingsForm } from "./ficus-settings";

export const metadata: Metadata = { title: "Settings" };

export default function FicusSettingsPage() {
  return (
    <>
      <FicusHeader title="Ficus settings" back={{ href: "/ficus", label: "Back to plants" }} />
      <main className={`${ui.page} pt-5`}>
        <FicusSettingsForm />
      </main>
    </>
  );
}
