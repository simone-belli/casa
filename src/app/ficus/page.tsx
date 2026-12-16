import { ui } from "@/components/ui";
import { FicusHeader } from "./header";
import { PlantsView } from "./plants-view";

export default function FicusPage() {
  return (
    <>
      <FicusHeader home />
      <main className={ui.page}>
        <PlantsView />
      </main>
    </>
  );
}
