import { expect, test } from "bun:test";
import { type HudLayout, layoutIdSchema } from "@hype/tf-hud";

import { type FontFile, fileOfFont, newUploadId } from "./font-files";
import { emptyLayout, removeFont, replaceFont } from "./layout";

const kept = (name: string) => ({ name }) as FontFile;
const upload = (id: string, file: string) =>
	({ file, id, kind: "upload" }) as const;

test("the fonts of two HUDs never share an id (#5363)", () => {
	const ids = Array.from({ length: 200 }, newUploadId);
	expect(new Set(ids).size).toBe(200);
	for (const id of ids) {
		expect(layoutIdSchema.safeParse(id).success).toBe(true);
	}
});

test("another HUD's file under the same id is not this font's (#5363)", () => {
	const files = new Map([["upload1", kept("Second.ttf")]]);
	expect(fileOfFont(files, upload("upload1", "Second.ttf"))?.name).toBe(
		"Second.ttf"
	);
	expect(fileOfFont(files, upload("upload1", "First.ttf"))).toBeUndefined();
	expect(fileOfFont(files, upload("upload2", "Second.ttf"))).toBeUndefined();
});

/** Uses the font everywhere a layout can. */
function usedEverywhere(): HudLayout {
	const layout = emptyLayout();
	return {
		...layout,
		fonts: [upload("upload1", "Mine.ttf"), upload("upload2", "Other.ttf")],
		screens: {
			game: {
				elements: {
					health: {
						font: { font: "upload1", size: 30 },
						parts: { value: { font: { font: "upload1", size: 20 } } },
						settings: { big: { font: "upload1", size: 40 }, glow: true },
					},
				},
			},
		},
		theme: { ...layout.theme, fonts: { numbers: "upload1", text: "upload2" } },
	};
}

test("a font uploaded again takes the old one's place everywhere (#5668)", () => {
	const before = usedEverywhere();
	const next = replaceFont(before, "upload1", upload("upload3", "Mine.ttf"));
	expect(next).toEqual(
		JSON.parse(JSON.stringify(before).replaceAll("upload1", "upload3"))
	);
});

test("a removed font is gone everywhere, and nothing else is (#5669)", () => {
	const next = removeFont(usedEverywhere(), "upload1");
	expect(next.fonts).toEqual([upload("upload2", "Other.ttf")]);
	expect(next.theme.fonts).toEqual({ text: "upload2" });
	expect(next.screens.game?.elements.health?.settings).toEqual({ glow: true });
	expect(JSON.stringify(next)).not.toContain("upload1");
});
