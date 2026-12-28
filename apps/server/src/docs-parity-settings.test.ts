// The in-game settings page of the player docs names every setting that a
// player without Titan+ has in game, and every chat prefix they may pick. A new
// row in the settings list fails here until the page has it. Pure: no database.
import { describe, expect, test } from "bun:test";

import { CHAT_PREFIXES } from "@hype/contracts/player-setting-types";
import { playerSettingsFor } from "@hype/contracts/player-settings";

import { doc } from "./testing/docs";

/** What the page says where it does not use the label of the site. */
const PAGE_WORDS: Record<string, string> = {
	"2 Letter Country Code": "2 or 3 letter country code",
	"Campaign Contract Progress": "/ campaign contract /",
	"Career Rank": "xp, rank, national rank",
	Connects: "players connecting",
	"Kill-Death Ratio": "rounds won, k/d",
	"MvM Times: Stars": "mvm times: pr, wr, stars",
	"MvM Times: WR": "mvm times: pr, wr, stars",
	"Robot Kill-Death Ratio": "robot k/d",
	"Round/Wave End Summary": "round and wave end summaries",
};

describe("getting-started/in-game-settings.mdx", () => {
	const page = doc("getting-started/in-game-settings.mdx").toLowerCase();
	const missing = (labels: string[]) =>
		labels.filter(
			(label) => !page.includes((PAGE_WORDS[label] ?? label).toLowerCase())
		);

	test("names every setting everybody has in game", () => {
		const labels = playerSettingsFor("game")
			.filter((setting) => setting.access === "everyone")
			.map((setting) => setting.label);
		expect(labels.length).toBeGreaterThan(50);
		expect(missing(labels)).toEqual([]);
	});

	test("names every chat prefix everybody may pick", () => {
		const labels = CHAT_PREFIXES.filter((prefix) => !prefix.access).map(
			(prefix) => prefix.label
		);
		expect(missing(labels)).toEqual([]);
	});
});
