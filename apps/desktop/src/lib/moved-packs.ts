import type { InstallReport } from "./types";

/** What to say when a new version replaced files the player had edited. */
export function editsNote(saved = 0): string | undefined {
	if (saved === 0) {
		return;
	}
	return saved === 1
		? "Your version of 1 file is in its #your-edits folder."
		: `Your versions of ${saved} files are in its #your-edits folder.`;
}

/** What to say when an update split files off into packs of their own. */
export function movedNote(moved: InstallReport["moved"]): string | undefined {
	if (moved.length === 0) {
		return;
	}
	const names = moved.map((pack) => pack.name).join(" and ");
	return moved.length === 1
		? `${names} is now a separate pack. Your files were kept.`
		: `${names} are now separate packs. Your files were kept.`;
}
