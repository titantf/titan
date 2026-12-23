/** Downloads page sections, from each pack's key (pure, unit tested). */
import { isMod } from "./mods";

const SPACES = /\s+/u;

export type SectionId = "titan" | "modes" | "maps" | "mods" | "pictures";

export const SECTIONS: { blurb: string; id: SectionId; title: string }[] = [
	{ blurb: "Needed on every Titan server", id: "titan", title: "Titan" },
	{ blurb: "Maps and files for each mode", id: "modes", title: "Game modes" },
	{ blurb: "Custom maps by type", id: "maps", title: "Maps" },
	{
		blurb: "Installed and updated here",
		id: "mods",
		title: "HUDs and mods",
	},
	{
		blurb: "Saved to your Pictures folder, never into TF2",
		id: "pictures",
		title: "Pictures and brand",
	},
];

/**
 * Pictures packs, and HUDs and mods, have their own sections; of the rest, `mode-*` packs are game
 * modes, `maps-*` packs are maps and the others are Titan. Titan's own maps
 * (`maps-titan`) sit with Titan Core: every server needs both.
 */
export function packSection(key: string, target?: string): SectionId {
	if (target === "pictures") {
		return "pictures";
	}
	if (isMod(key)) {
		return "mods";
	}
	if (key.startsWith("mode-")) {
		return "modes";
	}
	if (key === "maps" || (key.startsWith("maps-") && key !== "maps-titan")) {
		return "maps";
	}
	return "titan";
}

/** Packs grouped in section order; sections without packs are left out. */
export function groupPacks<T extends { key: string; target?: string }>(
	packs: T[],
	sectionOf: (key: string, target?: string) => SectionId = packSection
): { blurb: string; id: SectionId; packs: T[]; title: string }[] {
	return SECTIONS.map((section) => ({
		...section,
		packs: packs.filter((p) => sectionOf(p.key, p.target) === section.id),
	})).filter((section) => section.packs.length > 0);
}

/** The section's bulk button: Update all when every pack to get is an update. */
export function bulkLabel(toGet: { status: string }[]) {
	const updatesOnly =
		toGet.length > 0 && toGet.every((p) => p.status === "outdated");
	return `${updatesOnly ? "Update all" : "Install all"} (${toGet.length})`;
}

/** Whether a download matches what was typed in "Search packs". */
export function matchesSearch(
	item: { description: string; name: string },
	query: string
): boolean {
	const text = `${item.name} ${item.description}`.toLowerCase();
	return query
		.toLowerCase()
		.split(SPACES)
		.every((word) => text.includes(word));
}
