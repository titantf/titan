import { describe, expect, test } from "bun:test";

import { coverFor, pickCovers } from "./covers";

const shot = (id: string, mapName: string, kind = "upload") => ({
	id,
	kind,
	mapName,
	url: `https://media.titan.tf/${id}.webp`,
});

describe("pickCovers", () => {
	const covers = pickCovers({
		chosen: [{ coverId: "b", name: "pl_upward" }],
		library: [
			{ map: "PL_Upward", thumbnailUrl: "https://x/upward.png" },
			{ map: "koth_new", thumbnailUrl: " https://x/new.png " },
			{ map: "koth_old", thumbnailUrl: "" },
			{ map: "koth_old", thumbnailUrl: "https://x/stale.png" },
		],
		shots: [
			shot("a", "pl_upward"),
			shot("b", "pl_upward"),
			shot("c", "cp_x"),
			shot("menu", "mvm_x", "menu"),
			shot("wiki", "mvm_x", "scraped"),
			shot("camera", "mvm_x", "spectator"),
		],
	});

	test("the chosen cover beats newer pictures and the thumbnail", () => {
		expect(covers.get("pl_upward")).toBe("https://media.titan.tf/b.webp");
	});

	test("without a choice the newest approved picture", () => {
		expect(covers.get("cp_x")).toBe("https://media.titan.tf/c.webp");
	});

	test("a picture from inside the map beats a newer menu picture", () => {
		expect(covers.get("mvm_x")).toBe("https://media.titan.tf/camera.webp");
	});

	test("the staff thumbnail only when the database has no picture", () => {
		expect(covers.get("koth_new")).toBe("https://x/new.png");
	});

	test("only the newest library row of a map counts", () => {
		expect(covers.has("koth_old")).toBe(false);
	});

	test("found by the name a server reports", () => {
		expect(coverFor(covers, "workshop/CP_X.ugc123")).toBe(
			"https://media.titan.tf/c.webp"
		);
		expect(coverFor(covers, "cp_none")).toBeNull();
	});
});
