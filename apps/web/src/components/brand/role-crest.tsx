import { cn } from "@hype/ui/lib/utils";

import { TitanMark } from "@/components/site/logo";

/*
 * Role crests: the staff and Titan+ chips, each carrying the Titan sword.
 * One chip for chat, the forum, posts and profiles (the legacy precedence,
 * Chief Admin > Admin > Mod > Titan+, is decided on the server).
 *
 *  - Chief Admin: Titan navy with a gold sword, the same in light and dark.
 *  - Admin: ink (the text colour) with the sword in the page colour.
 *  - Mod: a tint of the text colour, sword and label in ink.
 *  - Titan+: the 2026 colours, four chips wide and drifting (level-badges.css).
 *
 * No outlines: the fill tells them apart.
 */

export type CrestKind = "root" | "admin" | "mod" | "plus";

export const CREST_LABEL: Record<CrestKind, string> = {
	admin: "Admin",
	mod: "Mod",
	plus: "Titan+",
	root: "Chief Admin",
};

const CHIP: Record<CrestKind, string> = {
	admin: "bg-foreground text-background",
	mod: "bg-tint-strong text-foreground",
	plus: "role-crest-plus",
	root: "bg-[oklch(0.3_0.08_262)] text-white",
};

const SWORD: Record<CrestKind, string> = {
	admin: "",
	mod: "",
	plus: "",
	root: "text-[oklch(0.86_0.13_80)]",
};

/** One staff or Titan+ chip, 16px tall. `label` overrides the default name. */
export function RoleCrest({
	kind,
	label,
	className,
}: {
	kind: CrestKind;
	label?: string;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-4 shrink-0 items-center gap-[3px] rounded-[5px] pr-[5px] pl-[3px] text-[10px] leading-none font-semibold tracking-wide uppercase",
				CHIP[kind],
				className
			)}
			data-crest={kind}
		>
			<TitanMark className={cn("h-[11px]", SWORD[kind])} tiny />
			{label ?? CREST_LABEL[kind]}
		</span>
	);
}
