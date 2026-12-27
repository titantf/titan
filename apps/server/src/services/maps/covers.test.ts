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
		entries: [
			{ coverId: "b", name: "pl_upward" },
			{ coverId: null, name: "cp_plaza_v1" },
			{ coverId: null, name: "cp_alone_v1" },
		],
		library: [
			{ map: "PL_Upward", thumbnailUrl: "https://x/upward.png" },
			{ map: "koth_new", thumbnailUrl: " https://x/new.png " },
			{ map: "cp_plaza_v4", thumbnailUrl: "" },
			{ map: "koth_old", thumbnailUrl: "" },
			{ map: "koth_old", thumbnailUrl: "https://x/stale.png" },
		],
		shots: [
			shot("a", "pl_upward"),
			shot("b", "pl_upward"),
			shot("c", "cp_x"),
			shot("plaza2", "cp_plaza_v2"),
			shot("plaza3", "cp_plaza_v3"),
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

	test("a version without a picture has the newest other version's", () => {
		const newest = "https://media.titan.tf/plaza3.webp";
		expect(covers.get("cp_plaza_v4")).toBe(newest);
		expect(covers.get("cp_plaza_v1")).toBe(newest);
		expect(covers.get("cp_plaza_v2")).toBe(
			"https://media.titan.tf/plaza2.webp"
		);
		expect(covers.has("cp_alone_v1")).toBe(false);
	});

	test("found by the name a server reports", () => {
		expect(coverFor(covers, "workshop/CP_X.ugc123")).toBe(
			"https://media.titan.tf/c.webp"
		);
		expect(coverFor(covers, "cp_none")).toBeNull();
	});
});
