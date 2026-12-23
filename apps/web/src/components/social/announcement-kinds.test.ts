import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { MOMENT_KINDS } from "@hype/contracts/feed-settings";
import {
	announcementStyle,
	headline,
	splitSubtitle,
} from "@/components/social/announcement-kinds";
import { readStylesheet } from "@/lib/read-stylesheet";

const css = readStylesheet(join(import.meta.dir, "..", "..", "announce.css"));

// Every system kind the server writes (services/social/system-posts.ts).
const KINDS = [
	"lfg",
	"daily_raid",
	"safe_new",
	"safe_unlocked",
	"safe_exploded",
	"safe_status",
	"lottery_status",
	"lottery_winner",
	"blog",
	"patch",
	"giveaway",
	"marriage",
	"mystery_box",
	"plus_donation",
	"lottery_contribution",
	"community_challenge_started",
	"community_challenge_completed",
	"season_top",
	"guild_founded",
	"secret_santa",
	...MOMENT_KINDS,
];

const event = { href: "/", icon: "check", subtitle: "", title: "" };

describe("announcement styles", () => {
	test("a player's own post is not an announcement", () => {
		expect(announcementStyle({ event: null, kind: "user" })).toBeNull();
	});

	test("every system kind has its own dress, with colours in the stylesheet", () => {
		for (const kind of KINDS) {
			const style = announcementStyle({ event, kind });
			expect(style).not.toBeNull();
			expect(style?.theme).not.toBe("notice");
			expect(style?.label.length).toBeGreaterThan(0);
			expect(style?.action.length).toBeGreaterThan(0);
			expect(css).toContain(`.ann[data-theme="${style?.theme}"]`);
		}
	});

	test("a kind added later still gets a banner, not a post", () => {
		const style = announcementStyle({ event, kind: "something_new" });
		expect(style?.theme).toBe("notice");
		expect(style?.tier).toBe("strip");
	});

	test("the loud kinds are banners and the frequent ones are strips", () => {
		const tier = (kind: string) => announcementStyle({ event, kind })?.tier;
		expect(tier("community_challenge_started")).toBe("banner");
		expect(tier("daily_raid")).toBe("banner");
		expect(tier("lottery_winner")).toBe("banner");
		expect(tier("lottery_status")).toBe("strip");
		expect(tier("plus_donation")).toBe("strip");
		expect(tier("secret_santa")).toBe("banner");
		expect(tier("guild_founded")).toBe("strip");
		expect(tier("rebirth")).toBe("banner");
		expect(tier("jackpot_win")).toBe("banner");
		expect(tier("guild_joined")).toBe("strip");
		expect(tier("rare_drop")).toBe("strip");
	});
});

describe("splitSubtitle", () => {
	test("a community goal that started: name and count", () => {
		expect(splitSubtitle("Destroy 1,000 tanks (312/1,000)")).toEqual({
			note: "",
			progress: { done: 312, percent: 31, total: 1000 },
			text: "Destroy 1,000 tanks",
		});
	});

	test("a community goal that finished: name, count and the note after the dash", () => {
		const parts = splitSubtitle(
			"Destroy 1,000 tanks 1,000/1,000 — Everyone who contributed has been rewarded."
		);
		expect(parts.text).toBe("Destroy 1,000 tanks");
		expect(parts.progress).toEqual({ done: 1000, percent: 100, total: 1000 });
		expect(parts.note).toBe("Everyone who contributed has been rewarded.");
	});

	test("text with no count comes back as it is", () => {
		expect(splitSubtitle("Crack it open!")).toEqual({
			note: "",
			progress: null,
			text: "Crack it open!",
		});
		expect(splitSubtitle("")).toEqual({ note: "", progress: null, text: "" });
	});

	test("a hyphen in a name is not a dash", () => {
		expect(splitSubtitle("Titanium Tank - late night Party").text).toBe(
			"Titanium Tank - late night Party"
		);
	});

	test("more than the goal is still 100, and a zero goal is no meter", () => {
		expect(splitSubtitle("Win (12/10)").progress?.percent).toBe(100);
		expect(splitSubtitle("Win (3/0)").progress).toBeNull();
	});
});

describe("headline", () => {
	test("drops the closing full stop or exclamation marks only", () => {
		expect(headline("A new community goal has started.")).toBe(
			"A new community goal has started"
		);
		expect(headline("A new safe has arrived!")).toBe("A new safe has arrived");
		expect(headline("Lottery #1")).toBe("Lottery #1");
	});
});
