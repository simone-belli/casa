import { SafeLink } from "@/components/safe-link";
import { SectionHeader } from "@/components/section-header";

/** The Ficus header; on the plants list it carries the settings button. */
export function FicusHeader({
  title = "Ficus",
  back = { href: "/", label: "Back to Casa" },
  home,
}: {
  title?: string;
  back?: { href: string; label: string };
  /** The plants list: the title is the logo, and settings are a tap away. */
  home?: boolean;
}) {
  return (
    <SectionHeader
      logo={{ src: "/brand/ficus.svg", href: "/ficus", label: "Ficus home" }}
      casaLink
      title={title}
      hideTitle={home}
      back={back}
      action={
        home && (
          <SafeLink href="/ficus/settings" aria-label="Ficus settings" className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-2xl active:bg-white/20">
            ⚙︎
          </SafeLink>
        )
      }
    />
  );
}
