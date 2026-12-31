import type { ServerThemeLook } from "@hype/contracts/staff-server-theme-looks";
import { hashKey } from "@tanstack/react-query";

interface PresetDraft {
	look: ServerThemeLook;
	title: string;
}

/** Something differs from what the form opened with. */
export const isPresetChanged = (now: PresetDraft, first: PresetDraft) =>
	now.title.trim() !== first.title.trim() ||
	// The order of the fields does not count.
	hashKey([now.look]) !== hashKey([first.look]);
