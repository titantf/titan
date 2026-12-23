// The game commands: what each one shows, who sees it, and what it says when
// there is nothing to show.
import { describe, expect, test } from "bun:test";

import { timeLeft } from "../src/text";
import { ID } from "./fixtures";
import { bot, SITE } from "./game-bot";
import { NOW, PROFILE, SERVER_ID, season, servers, YOU } from "./game-fixtures";
import { fixturePlayer } from "./player-fixtures";

describe("time left", () => {
	test("days, then hours, then the end", () => {
		const at = (ms: number) => timeLeft(new Date(NOW + ms).toISOString(), NOW);
		expect(at(16.5 * 86_400_000)).toBe("16 days left");
		expect(at(86_400_000)).toBe("1 day left");
		expect(at(5 * 3_600_000)).toBe("5 hours left");
		expect(at(60_000)).toBe("Less than an hour left");
		expect(at(0)).toBe("Ended");
		expect(timeLeft("not a date", NOW)).toBe("Ended");
	});
});

describe("/profile", () => {
	const user = (value: string) => [{ name: "user", type: 6, value }];

	test("without options: the asker's own level, playtime, guild and badges", async () => {
		const { calls, run } = bot();
		const res = await run("profile");
		expect(calls).toEqual([
			`profile:${JSON.stringify({ discordId: ID.alpha, self: true })}`,
		]);
		expect(res.private).toBe(false);
		expect(res.card?.blocks.map((b) => b.type)).toEqual([
			"hero",
			"tiles",
			"progress",
			"rows",
		]);
		const text = res.embed?.description;
		expect(text).toContain("Alpha");
		expect(text).toContain("Level 12");
		expect(text).toContain("\\[FIX\\] Fixture Guild");
		expect(text).toContain("Playtime **142.5 h**");
		expect(text).toContain("8,210 / 20,000 XP");
		expect(text).toContain("11,790 XP to go");
		expect(text).toContain("Fixture event badge");
		expect(res.buttons.map((b) => b.url)).toEqual([
			`${SITE}/u/76561198300000001?from=discord`,
			`${SITE}/guilds/FIX`,
		]);
	});

	test("after a rebirth the level carries the R mark, names lose colour codes", async () => {
		const { run } = bot({
			profile: () =>
				Promise.resolve({
					player: fixturePlayer({
						level: 12,
						name: "<#ef8141>Reborn",
						rebirths: 2,
					}),
					profile: PROFILE,
					status: "ok",
				}),
		});
		const [hero] = (await run("profile")).card?.blocks ?? [];
		expect(hero).toMatchObject({
			figure: { label: "Level", value: "R2 · 12" },
			name: "Reborn",
		});
	});

	test("a member who shares is shown, a name is looked up", async () => {
		const { run } = bot();
		const bravo = await run("profile", ID.nobody, user(ID.bravo));
		expect(bravo.card?.blocks[0]).toMatchObject({ type: "hero" });
		const alpha = await run("profile", ID.nobody, [
			{ name: "player", type: 3, value: " Alpha " },
		]);
		expect(alpha.embed?.description).toContain("Alpha");
	});

	test("a private profile is answered privately to its owner only", async () => {
		const { run } = bot();
		const own = await run("profile", ID.hidden);
		expect(own.private).toBe(true);
		expect(own.card?.private).toBe(true);
		const other = await run("profile", ID.nobody, user(ID.hidden));
		expect(other.private).toBe(true);
		expect(other.card).toBeUndefined();
	});

	test("not linked, not shared and private read the same to others", async () => {
		const { run } = bot();
		const replies: (string | undefined)[] = [];
		for (const id of [ID.alpha, ID.hidden, ID.nobody]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await run("profile", ID.bravo, user(id));
			expect(res.private).toBe(true);
			replies.push(res.content?.replaceAll(id, "ID"));
		}
		expect(new Set(replies).size).toBe(1);
		expect(replies[0]).toContain("There is no profile to show");
	});

	test("an unlinked asker is told how to link", async () => {
		const res = await bot().run("profile", ID.nobody);
		expect(res.private).toBe(true);
		expect(res.content).toContain("not linked");
		expect(res.buttons[0]?.url).toBe(`${SITE}/settings/connections`);
	});
});

describe("/season", () => {
	test("shows the asker's standing, the time left and the top players", async () => {
		const { calls, run } = bot();
		const res = await run("season");
		expect(calls).toEqual([`season:${ID.alpha}`]);
		expect(res.private).toBe(false);
		expect(res.card).toMatchObject({
			kind: "panel",
			private: false,
			right: "16 days left",
			title: "Season 1",
		});
		expect(res.card?.blocks.map((b) => b.type)).toEqual([
			"tiles",
			"progress",
			"rows",
		]);
		expect(res.embed?.description).toContain("Your rank **\\#12**");
		expect(res.embed?.description).toContain("1,380 / 4,200 XP");
		expect(res.embed?.description).toContain("level 30 season badge");
		// Names from players are plain text.
		expect(res.embed?.description).not.toContain("[x](https://e.x)");
		expect(res.buttons).toEqual([
			expect.objectContaining({ url: `${SITE}/leaderboards/seasons` }),
		]);
	});

	test("shows the running battle pass and its next reward", async () => {
		const pass = {
			level: 4,
			maxLevel: 20,
			name: "Winter Pass",
			nextReward: { image: null, level: 5, name: "Gift Box" },
		};
		const res = await bot({
			season: () => Promise.resolve(season({ you: { ...YOU, pass } })),
		}).run("season");
		expect(res.embed?.description).toContain("Battle pass **4 / 20**");
		expect(res.embed?.description).toContain("Gift Box");
	});

	test("a private profile is answered privately", async () => {
		const res = await bot({
			season: () => Promise.resolve(season({ you: { ...YOU, private: true } })),
		}).run("season");
		expect(res.private).toBe(true);
		expect(res.card?.private).toBe(true);
	});

	test("without a link: the top players and how to link", async () => {
		const res = await bot({
			season: () => Promise.resolve(season({ you: null })),
		}).run("season", ID.nobody);
		expect(res.private).toBe(false);
		expect(res.card?.blocks.map((b) => b.type)).toEqual(["rows", "text"]);
		expect(res.embed?.description).toContain("/link");
	});

	test("no season: says so", async () => {
		const res = await bot({
			season: () => Promise.resolve({ season: null, top: [], you: null }),
		}).run("season");
		expect(res.card).toBeUndefined();
		expect(res.content).toContain("No season");
	});
});

describe("/servers", () => {
	test("lists the servers with people on them and a join button each", async () => {
		const res = await bot().run("servers");
		expect(res.card?.right).toBe("24 players online");
		// The backend counts people and bots apart, so nothing is taken off here.
		expect(res.embed?.description).toContain("24 / 32");
		expect(res.embed?.description).toContain("Payload Badwater");
		expect(res.buttons.map((b) => b.url)).toEqual([
			`${SITE}/servers`,
			`${SITE}/api/servers/${SERVER_ID}/connect`,
		]);
		expect(res.buttons[1]?.label).toBe("Join Fixture x1000 Hong Kong");
	});

	test("never more than five buttons, labels within Discord's limit", async () => {
		const [one] = servers().servers;
		const many = Array.from({ length: 12 }, (_, i) => ({
			...(one as NonNullable<typeof one>),
			name: `Fixture server with a very long name number ${i}`,
		}));
		const res = await bot({
			servers: () => Promise.resolve(servers({ servers: many })),
		}).run("servers");
		expect(res.buttons).toHaveLength(5);
		for (const b of res.buttons) {
			expect(b.label.length).toBeLessThanOrEqual(80);
		}
		expect(res.card?.blocks[0]).toMatchObject({ type: "rows" });
	});

	test("nothing up, or not known: says which", async () => {
		const none = (statusKnown: boolean) =>
			bot({
				servers: () => Promise.resolve({ online: 0, servers: [], statusKnown }),
			}).run("servers");
		expect((await none(true)).content).toContain("No server is up");
		expect((await none(false)).content).toContain("not available");
	});
});
