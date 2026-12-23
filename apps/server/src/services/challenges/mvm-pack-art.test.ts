// #1557: an episode's pack and its Hard pack show two different pictures of
// their own map.
import { describe, expect, test } from "bun:test";

import { pickPackArt } from "./mvm-pack-art";

const shot = (id: string, mapName: string) => ({
	id,
	mapName,
	url: `https://media.test/${id}.webp`,
});
const NO_COVERS = new Set<string>();

describe("pickPackArt", () => {
	test("the chosen cover is the normal pack's, the next picture the Hard one's", () => {
		const art = pickPackArt(
			[shot("new", "mvm_ma_ep2_3_v4"), shot("cover", "mvm_ma_ep2_3_v4")],
			new Set(["cover"])
		);
		expect(art.get("ma-ep2")).toBe("https://media.test/cover.webp");
		expect(art.get("ma-ep2-hard")).toBe("https://media.test/new.webp");
	});

	test("episodes with alike names keep their own maps", () => {
		const art = pickPackArt(
			[
				shot("ten", "mvm_ma_ep10_3_v4"),
				shot("ten-b", "MVM_MA_EP10b_3_v3"),
				shot("one", "mvm_ma_ep1_3_v4"),
			],
			NO_COVERS
		);
		expect(Object.fromEntries(art)).toEqual({
			"ma-ep1": "https://media.test/one.webp",
			"ma-ep10": "https://media.test/ten.webp",
			"ma-ep10b": "https://media.test/ten-b.webp",
		});
	});

	test("the second picture comes from the same version of the map first", () => {
		const art = pickPackArt(
			[
				shot("v4", "mvm_ma_ep9_3_v4"),
				shot("v3", "mvm_ma_ep9_3"),
				shot("v4-b", "mvm_ma_ep9_3_v4"),
			],
			NO_COVERS
		);
		expect(art.get("ma-ep9-hard")).toBe("https://media.test/v4-b.webp");
	});

	test("one picture, or the same one twice, leaves the Hard pack without", () => {
		const art = pickPackArt(
			[shot("a", "mvm_ma_ep3_3_v5"), shot("a", "mvm_ma_ep3_3")],
			NO_COVERS
		);
		expect(art.get("ma-ep3")).toBe("https://media.test/a.webp");
		expect(art.has("ma-ep3-hard")).toBe(false);
	});
});
