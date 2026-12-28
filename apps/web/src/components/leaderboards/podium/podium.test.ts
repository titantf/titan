import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LeaderboardPodium } from "./leaderboard-podium";
import { podiumFigureMode } from "./podium-figure-slot";
import {
	type PodiumEntry,
	podiumLabel,
	podiumLook,
	podiumOrdinal,
	toPodiumEntries,
} from "./podium-model";
import { PodiumStandee } from "./podium-standee";

describe("podiumFigureMode", () => {
	const base = { has3D: true, isPhone: false, reducedMotion: false };

	test("all three places on a desktop with motion get the live 3D view", () => {
		for (const rank of [1, 2, 3] as const) {
			expect(podiumFigureMode({ ...base, rank })).toBe("live3d");
		}
	});

	test("phones and reduced motion get stills for every rank", () => {
		for (const rank of [1, 2, 3] as const) {
			expect(podiumFigureMode({ ...base, isPhone: true, rank })).toBe("still");
			expect(podiumFigureMode({ ...base, rank, reducedMotion: true })).toBe(
				"still"
			);
		}
	});

	test("no worn look keeps the avatar, whatever the screen", () => {
		for (const rank of [1, 2, 3] as const) {
			for (const isPhone of [false, true]) {
				for (const reducedMotion of [false, true]) {
					expect(
						podiumFigureMode({ has3D: false, isPhone, rank, reducedMotion })
					).toBe("avatar");
				}
			}
		}
	});
});

describe("toPodiumEntries", () => {
	interface Row {
		name: string;
		score: number;
		steamId: string;
	}
	const row = (i: number): Row => ({
		name: `Player ${i}`,
		score: 1000 - i,
		steamId: `7656119800000000${i}`,
	});
	const map = (r: Row) => ({
		avatarUrl: null,
		href: `/u/${r.steamId}`,
		name: r.name,
		value: `${r.score} score`,
	});

	test("takes the first three rows, ranked 1, 2, 3", () => {
		const entries = toPodiumEntries([0, 1, 2, 3, 4].map(row), map);
		expect(entries.map((e) => [e.rank, e.name])).toEqual([
			[1, "Player 0"],
			[2, "Player 1"],
			[3, "Player 2"],
		]);
		expect(entries[0]).toEqual({
			avatarUrl: null,
			href: "/u/76561198000000000",
			name: "Player 0",
			rank: 1,
			value: "1000 score",
		});
	});

	test("a board of one or two rows gives one or two places", () => {
		expect(toPodiumEntries([row(0)], map).map((e) => e.rank)).toEqual([1]);
		expect(toPodiumEntries([row(0), row(1)], map).map((e) => e.rank)).toEqual([
			1, 2,
		]);
	});

	test("an empty board gives no places", () => {
		expect(toPodiumEntries([], map)).toEqual([]);
	});

	test("the mapper gets the place's rank", () => {
		const entries = toPodiumEntries([row(0), row(1)], (r, rank) => ({
			...map(r),
			value: `rank ${rank}`,
		}));
		expect(entries.map((e) => [e.rank, e.value])).toEqual([
			[1, "rank 1"],
			[2, "rank 2"],
		]);
	});

	test("tied rows share their rank, each on a place of its own", () => {
		const tied = (...ranks: number[]) =>
			toPodiumEntries(
				ranks.map((rank, i) => ({ ...row(i), rank })),
				(r, place) => ({ ...map(r), value: `place ${place}` }),
				(r) => r.rank
			).map((e) => [e.rank, e.value]);
		expect(tied(1, 1, 3)).toEqual([
			[1, "place 1"],
			[1, "place 2"],
			[3, "place 3"],
		]);
		expect(tied(1, 2, 2).map(([rank]) => rank)).toEqual([1, 2, 2]);
		expect(tied(1, 1, 1).map(([rank]) => rank)).toEqual([1, 1, 1]);
	});

	test("a player's name loses its chat colour codes, other names stay", () => {
		const players = toPodiumEntries(
			[{ ...row(0), name: "<#ef8141>Poot Man" }, row(1)],
			(r) => ({ ...map(r), steamId: r.steamId })
		);
		expect(players.map((e) => e.name)).toEqual(["Poot Man", "Player 1"]);
		const [country] = toPodiumEntries([{ ...row(0), name: "<#ef8141>" }], map);
		expect(country?.name).toBe("<#ef8141>");
	});

	test("country rows keep their flag code, even an unknown one", () => {
		const entries = toPodiumEntries(
			[
				{ code: "SG", name: "Singapore" },
				{ code: null, name: "Unknown" },
			],
			(c) => ({ flagCode: c.code, name: c.name, value: "1 score" })
		);
		expect(entries.map((e) => e.flagCode)).toEqual(["SG", null]);
	});
});

describe("LeaderboardPodium markup", () => {
	const render = (entries: PodiumEntry[]) =>
		renderToStaticMarkup(
			createElement(LeaderboardPodium, { entries, metricLabel: "score" })
		);
	const text = (html: string) => html.replace(/<[^>]+>/g, "");

	test("an ordered list, best first, each place read as ordinal, name, value", () => {
		const html = render([
			{ name: "Bronze B", rank: 3, value: "3 score" },
			{ href: "/u/1", name: "Gold G", rank: 1, value: "9 score" },
			{ name: "Silver S", rank: 2, tf2Class: "heavy", value: "5 score" },
		]);
		expect(html).toContain('<ol aria-label="Top three by score"');
		const said = text(html);
		const first = said.indexOf("1st place, Gold G, 9 score");
		const second = said.indexOf("2nd place, Silver S, 5 score");
		const third = said.indexOf("3rd place, Bronze B, 3 score");
		expect(first).toBeGreaterThan(-1);
		expect(second).toBeGreaterThan(first);
		expect(third).toBeGreaterThan(second);
	});

	test("one or two places still render; none renders nothing", () => {
		expect(
			render([{ name: "Solo", rank: 1, value: "1 score" }]).match(/<li /g)
		).toHaveLength(1);
		expect(
			render([
				{ name: "A", rank: 1, value: "2 score" },
				{ name: "B", rank: 2, value: "1 score" },
			]).match(/<li /g)
		).toHaveLength(2);
		expect(render([])).toBe("");
	});

	test("tied players all stand on the podium, and read the same place", () => {
		const html = render([
			{ name: "Tied A", rank: 1, value: "9 score" },
			{ name: "Tied B", rank: 1, value: "9 score" },
			{ name: "Third C", rank: 3, value: "3 score" },
		]);
		const said = text(html);
		expect(said).toContain("1st place, Tied A, 9 score");
		expect(said).toContain("1st place, Tied B, 9 score");
		expect(said).toContain("3rd place, Third C, 3 score");
		expect(html.match(/data-metal="gold"/g)).toHaveLength(2);
		for (const plinth of [1, 2, 3]) {
			expect(html).toContain(`data-rank="${plinth}"`);
		}
		expect(html.match(/class="podium-banner"/g)).toHaveLength(1);
	});

	test("a figure stands as given; a flag code shows a flag, not a person", () => {
		const html = render([
			{
				figure: createElement("img", { alt: "", src: "/w.png" }),
				name: "Worn",
				rank: 1,
				value: "1 score",
			},
			{ flagCode: "SG", name: "Singapore", rank: 2, value: "2 score" },
		]);
		expect(html).toContain('<img alt="" src="/w.png"/>');
		expect(html).toContain("podium-flag");
		// A picture: Windows has no flag emoji and would show the letters.
		expect(html).toContain("/flags/sg.svg");
		expect(html).not.toContain("podium-standee");
	});

	test("a country without a code flies a plain cloth", () => {
		const html = render([
			{ flagCode: null, name: "Unknown", rank: 1, value: "1 score" },
		]);
		expect(html).toContain("podium-flag-cloth");
		expect(html).not.toContain("data-flag");
	});
});

describe("PodiumStandee", () => {
	const upload = "a".repeat(32);
	const standee = (address: string) =>
		renderToStaticMarkup(
			createElement(PodiumStandee, { avatarUrl: address, name: "Worn" })
		);

	test("a moving avatar stands before its own wall, a still one is a picture", () => {
		const still = `https://media.titan.tf/looks/${upload}/blu-wall`;
		const moving = standee(`${still}.${"b".repeat(32)}-32-20.webp`);
		expect(moving).toContain("podium-print");
		expect(moving).toContain('class="flair-wall" data-team="blu"');
		expect(standee(`${still}.webp`)).not.toContain("podium-print");
	});
});

describe("labels", () => {
	test("each place reads as ordinal, name, value", () => {
		expect(podiumOrdinal(1)).toBe("1st");
		expect(podiumOrdinal(2)).toBe("2nd");
		expect(podiumOrdinal(3)).toBe("3rd");
		expect(
			podiumLabel({ name: "Kazotsky Kid", rank: 1, value: "1,204 kills" })
		).toBe("1st place, Kazotsky Kid, 1,204 kills");
	});
});

describe("podiumLook", () => {
	const look = (cls: "scout" | "heavy", seenAt: string) => ({
		class: cls,
		items: [],
		seenAt,
		team: "red" as const,
	});

	test("the newest public look stands on the podium", () => {
		const worn = {
			hidden: false,
			looks: [look("heavy", "2026-12-17"), look("scout", "2026-12-01")],
		};
		expect(podiumLook(worn)?.class).toBe("heavy");
	});

	test("a hidden card, no looks or no answer give the standee", () => {
		expect(
			podiumLook({ hidden: true, looks: [look("scout", "x")] })
		).toBeNull();
		expect(podiumLook({ hidden: false, looks: [] })).toBeNull();
		expect(podiumLook(undefined)).toBeNull();
	});
});
