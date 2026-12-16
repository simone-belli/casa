import type { Metadata } from "next";
import { ui } from "@/components/ui";
import { FicusHeader } from "../header";
import { ArchiveList } from "./archive-list";

export const metadata: Metadata = { title: "Archived plants" };

export default function ArchivePage() {
  return (
    <>
      <FicusHeader title="Archived plants" back={{ href: "/ficus", label: "Back to plants" }} />
      <main className={`${ui.page} pt-5`}>
        <ArchiveList />
      </main>
    </>
  );
}
