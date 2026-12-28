// /contracts and /challenge: what each one shows, who sees it, and what it
// says when there is nothing to show.
import { describe, expect, test } from "bun:test";

import { ID } from "./fixtures";
import { bot, SITE } from "./game-bot";
import { challenge, contracts } from "./progress-fixtures";

describe("/contracts", () => {
	test("the asker's running contracts with progress bars and the limits", async () => {
		const { calls, run } = bot();
		const res = await run("contracts");
		expect(calls).toEqual([`contracts:${ID.alpha}`]);
		expect(res.private).toBe(false);
		expect(res.buttons.map(({ label, url }) => ({ label, url }))).toEqual([
			{ label: "Contracts", url: `${SITE}/contracts` },
		]);
		expect(res.card?.title).toBe("Your contracts");
		const [tiles, list] = res.card?.blocks ?? [];
		expect(tiles).toEqual({
			items: [
				{ label: "Running", value: "4" },
				{ label: "Daily contracts", value: "1 / 5" },
				{ label: "Side contracts today", value: "1 / 3" },
			],
			type: "tiles",
		});
		if (list?.type !== "rows") {
			throw new Error("no contract rows");
		}
		expect(list.head).toBeUndefined();
		expect(list.rows.map((r) => [r.text, r.values, r.note, r.share])).toEqual([
			["Kill a player: 25", ["9 / 25"], "Daily contract · 3 days left", 9 / 25],
			[
				"Fixture Payload Shift",
				["11 / 15"],
				"Market contract · 3 hours left",
				11 / 15,
			],
			[
				"Fixture [x](https://e.x) @everyone",
				["600 / 600"],
				"Done: claim it on the website",
				1,
			],
			["Фикстура pack", ["0 / 3"], "Campaign contract", 0],
		]);
		// The fallback text escapes names, so a name cannot ping or link.
		expect(res.embed?.description).toContain("\\[x\\]");
		expect(res.embed?.description).toContain("\\@every");
	});

	test("more running than the list shows: the head says so", async () => {
		const { run } = bot({
			contracts: () => Promise.resolve(contracts({ held: 14 })),
		});
		const list = (await run("contracts")).card?.blocks[1];
		expect(list?.type === "rows" && list.head).toBe(
			"4 of 14, the rest on the website"
		);
	});

	test("nothing running: when the board restocks", async () => {
		const { run } = bot({
			contracts: () => Promise.resolve(contracts({ contracts: [], held: 0 })),
		});
		const text = (await run("contracts")).card?.blocks[1];
		expect(text).toEqual({
			text: "No contracts running. Pick one on the website. Next restock of the board: 6 hours left.",
			type: "text",
		});
	});

	test("a private profile: only the asker sees it", async () => {
		const { run } = bot({
			contracts: () => Promise.resolve(contracts({ private: true })),
		});
		expect((await run("contracts")).private).toBe(true);
	});

	test("not linked: a private reply with how to link", async () => {
		const { run } = bot({
			contracts: () => Promise.resolve({ status: "not_linked" }),
		});
		const res = await run("contracts", ID.nobody);
		expect(res.private).toBe(true);
		expect(res.card).toBeUndefined();
		expect(res.content).toContain("not linked to a Steam account");
	});
});

describe("/challenge", () => {
	test("the week's progress, the asker's part and the top players", async () => {
		const { calls, run } = bot();
		const res = await run("challenge");
		expect(calls).toEqual([`challenge:${ID.alpha}`]);
		expect(res.private).toBe(false);
		expect(res.buttons.map(({ label, url }) => ({ label, url }))).toEqual([
			{ label: "Community contract", url: `${SITE}/contracts/community` },
		]);
		expect(res.card?.title).toBe("Damage Tanks");
		expect(res.card?.right).toBe("5 days left");
		const [bar, tiles, top] = res.card?.blocks ?? [];
		expect(bar).toEqual({
			label: "Week 7",
			note: "18,750 to go",
			share: 31_250 / 50_000,
			type: "progress",
			value: "31,250 / 50,000",
		});
		expect(tiles).toEqual({
			items: [
				{ label: "Players", value: "184" },
				{ label: "Your points", value: "420" },
				{ label: "Your place", value: "#18" },
			],
			type: "tiles",
		});
		expect(
			top?.type === "rows" && top.rows.map((r) => [r.rank, r.values])
		).toEqual([
			[1, ["3,120 points"]],
			[2, ["2,411 points"]],
			[3, ["990 points"]],
		]);
	});

	test("not linked: no own tiles, and a line about /link", async () => {
		const { run } = bot({
			challenge: () => Promise.resolve(challenge({ you: null })),
		});
		const blocks = (await run("challenge", ID.nobody)).card?.blocks ?? [];
		expect(blocks[1]).toEqual({
			items: [{ label: "Players", value: "184" }],
			type: "tiles",
		});
		expect(blocks.at(-1)).toEqual({
			text: "Link your Steam account with /link to see your own part here.",
			type: "text",
		});
	});

	test("Overtime: the week goes on after the goal, with the next stage", async () => {
		const board = challenge();
		const inOvertime = async (stage: number | null) => {
			const { run } = bot({
				challenge: () =>
					Promise.resolve({
						...board,
						week: board.week && {
							...board.week,
							completedAt: "2026-12-14T20:00:00.000Z",
							overtime: { goal: 40_000, points: 30_000, stage, stages: 5 },
							progress: 80_000,
							status: "completed",
						},
					}),
			});
			return (await run("challenge")).card;
		};
		const card = await inOvertime(2);
		expect(card?.right).toBe("5 days left");
		expect(card?.blocks[0]).toMatchObject({
			note: "Goal reached. Overtime is on.",
			share: 1,
		});
		expect(card?.blocks[1]).toEqual({
			label: "Overtime",
			note: "Stage 2 of 5 is next",
			share: 0.75,
			type: "progress",
			value: "30,000 / 40,000",
		});
		expect((await inOvertime(null))?.blocks[1]).toMatchObject({
			note: "All 5 stages are done. Points still count.",
		});
	});

	test("goal reached: Completed, and a private profile stays private", async () => {
		const done = challenge();
		const { run } = bot({
			challenge: () =>
				Promise.resolve({
					...done,
					week: done.week && {
						...done.week,
						completedAt: "2026-12-14T20:00:00.000Z",
						progress: 50_000,
						status: "completed",
					},
					you: { points: 0, private: true, rank: null },
				}),
		});
		const res = await run("challenge");
		expect(res.private).toBe(true);
		expect(res.card?.right).toBe("Completed");
		expect(res.card?.blocks[0]).toMatchObject({
			note: "Goal reached. Well played, everyone.",
			share: 1,
		});
		expect(res.card?.blocks[1]).toMatchObject({
			items: [
				{ label: "Players", value: "184" },
				{ label: "Your points", value: "0" },
				{ label: "Your place", value: "None" },
			],
		});
	});

	test("no week runs: a notice and the community contract's page", async () => {
		const { run } = bot({
			challenge: () => Promise.resolve({ top: [], week: null, you: null }),
		});
		const res = await run("challenge");
		expect(res.card).toBeUndefined();
		expect(res.content).toBe("No community goal is running right now.");
		expect(res.buttons.map(({ label, url }) => ({ label, url }))).toEqual([
			{ label: "Community contract", url: `${SITE}/contracts/community` },
		]);
	});
});
