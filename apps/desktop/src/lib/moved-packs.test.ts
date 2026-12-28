import { expect, test } from "bun:test";

import { editsNote, movedNote } from "./moved-packs";

test("says where the player's edited files went", () => {
	expect(editsNote()).toBeUndefined();
	expect(editsNote(0)).toBeUndefined();
	expect(editsNote(1)).toBe(
		"Your version of 1 file is in its #your-edits folder."
	);
	expect(editsNote(2)).toBe(
		"Your versions of 2 files are in its #your-edits folder."
	);
});

test("names the packs that took over files", () => {
	expect(movedNote([])).toBeUndefined();
	expect(movedNote([{ key: "mode-ff2", name: "Freak Fortress" }])).toBe(
		"Freak Fortress is now a separate pack. Your files were kept."
	);
	expect(
		movedNote([
			{ key: "a", name: "A" },
			{ key: "b", name: "B" },
		])
	).toBe("A and B are now separate packs. Your files were kept.");
});
