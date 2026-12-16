import type { Metadata, Viewport } from "next";
import { FicusRounds } from "@/components/ficus-rounds";

export const metadata: Metadata = { title: { default: "Ficus", template: "%s · Ficus" } };
export const viewport: Viewport = { themeColor: "#4b2346" };

export default function FicusLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-theme="ficus" className="min-h-dvh bg-bg text-ink">
      <FicusRounds />
      {children}
    </div>
  );
}
