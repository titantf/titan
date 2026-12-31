// The leaderboard, rank and account commands against an in-memory backend.
import { describe, expect, test } from "bun:test";

import { BackendError } from "../src/backend";
import { createCommands } from "../src/commands";
import { COMMAND_DEFINITIONS } from "../src/definitions";
import {
	escapeName,
	type Interaction,
	interactionSchema,
} from "../src/interaction";
import { command, fakeBackend, ID, ping } from "./fixtures";

const COMMAND_NAME = /^[a-z]{1,32}$/;

const RANK_1 = /^#1 of /;
const RANK_3 = /^#3 of /;
const SITE = "https://hype.example.com";
const STEAM_ID = /7656119\d{10}/;

const user = (id: string) => [{ name: "user", type: 6, value: id }];
const player = (name: string) => [{ name: "player", type: 3, value: name }];
const state = (value: unknown) => [{ name: "state", type: 3, value }];

function setup() {
	const fake = fakeBackend();
	const handle = createCommands({
		backend: fake.backend,
		color: 0x4b_de_ff,
		siteName: "Hype",
		siteUrl: SITE,
	});
	const run = async (payload: unknown) => {
		const res = await handle(interactionSchema.parse(payload) as Interaction);
		return res as { data: any; type: number };
	};
	return { ...fake, handle, run };
}

describe("leaderboard", () => {
	test("lists top players with mentions off and names escaped", async () => {
		const { run } = setup();
		const res = await run(command("leaderboard", ID.nobody));
		expect(res.type).toBe(4);
		expect(res.data.allowed_mentions).toEqual({ parse: [] });
		const text: string = res.data.embeds[0].description;
		expect(text.indexOf("Alpha")).toBeLessThan(text.indexOf("Bravo"));
		expect(text).toContain("\\[x\\]\\(https\\:");
		expect(text).toContain("\\@everyone");
		expect(text).toContain(":flag_sg:");
		expect(res.data.flags).toBeUndefined();
		expect(res.data.components[0].components[0].url).toBe(
			`${SITE}/leaderboards/career`
		);
		expect(res.data.embeds[0].title).toContain("Career");
	});

	test("board=countries and dodgeball answer; an unknown board falls back to overall", async () => {
		const { run, calls } = setup();
		const countries = await run(
			command("leaderboard", ID.nobody, [
				{ name: "board", type: 3, value: "countries" },
			])
		);
		expect(countries.data.embeds[0].title).toContain("Countries");
		expect(countries.data.embeds[0].description).toContain("3 players");
		const dodge = await run(
			command("leaderboard", ID.nobody, [
				{ name: "board", type: 3, value: "dodgeball" },
			])
		);
		expect(dodge.data.embeds[0].title).toContain("Dodgeball");
		expect(dodge.data.embeds[0].url).toBe(`${SITE}/leaderboards/dodgeball`);
		await run(
			command("leaderboard", ID.nobody, [
				{ name: "board", type: 3, value: "../../admin" },
			])
		);
		expect(calls.at(-1)).toBe("leaderboard:overall");
	});
});

describe("rank", () => {
	test("with no option shows the caller's linked profile", async () => {
		const { run } = setup();
		const res = await run(command("rank", ID.alpha));
		const [embed] = res.data.embeds;
		expect(embed.title).toBe("Alpha");
		expect(embed.url).toBe(`${SITE}/u/76561198300000001?from=discord`);
		expect(embed.fields.find((f: any) => f.name === "Rank").value).toMatch(
			RANK_1
		);
		expect(embed.fields.find((f: any) => f.name === "KDR").value).toBe("2.50");
		expect(res.data.flags).toBeUndefined();
	});

	test("for an unlinked caller explains how to link, privately", async () => {
		const { run } = setup();
		const res = await run(command("rank", ID.nobody));
		expect(res.data.flags).toBe(64);
		expect(res.data.content).toContain("not linked");
		expect(res.data.components[0].components[0].url).toBe(
			`${SITE}/settings/connections`
		);
	});

	test("user= shows a member who turned sharing on", async () => {
		const { run, calls } = setup();
		const res = await run(command("rank", ID.nobody, user(ID.bravo)));
		expect(res.data.embeds[0].fields[0].value).toMatch(RANK_3);
		expect(res.data.embeds[0].url).toBe(
			`${SITE}/u/76561198300000002?from=discord`
		);
		expect(calls.at(-1)).toBe(`linked:${ID.bravo}:false`);
		expect(res.data.allowed_mentions).toEqual({ parse: [] });
	});

	test("user= shows nothing of a linked member who keeps sharing off (the default)", async () => {
		const { run, calls } = setup();
		const linkedOff = await run(command("rank", ID.bravo, user(ID.alpha)));
		expect(calls.at(-1)).toBe(`linked:${ID.alpha}:false`);
		expect(linkedOff.data.flags).toBe(64);
		expect(linkedOff.data.embeds).toBeUndefined();
		expect(linkedOff.data.components).toBeUndefined();
		expect(linkedOff.data.content).not.toContain("Alpha");
		expect(linkedOff.data.content).not.toMatch(STEAM_ID);
		expect(linkedOff.data.allowed_mentions).toEqual({ parse: [] });

		// Word for word the reply for a member with no link at all.
		const notLinked = await run(command("rank", ID.bravo, user(ID.nobody)));
		expect(notLinked.data.flags).toBe(64);
		expect(linkedOff.data.content.replaceAll(ID.alpha, "ID")).toBe(
			notLinked.data.content.replaceAll(ID.nobody, "ID")
		);
	});

	test("/sharing state:On makes the member visible to others, Off hides them again", async () => {
		const { run, calls } = setup();
		const on = await run(command("sharing", ID.alpha, state("on")));
		expect(calls.at(-1)).toBe(`setSharing:${ID.alpha}:true`);
		expect(on.data.flags).toBe(64);
		expect(on.data.content).toContain("Sharing is on");
		const seen = await run(command("rank", ID.nobody, user(ID.alpha)));
		expect(seen.data.embeds[0].title).toBe("Alpha");

		const off = await run(command("sharing", ID.alpha, state("off")));
		expect(calls.at(-1)).toBe(`setSharing:${ID.alpha}:false`);
		expect(off.data.flags).toBe(64);
		expect(off.data.content).toContain("Sharing is off");
		expect(off.data.content).toContain("your Discord name and username");
		const hidden = await run(command("rank", ID.nobody, user(ID.alpha)));
		expect(hidden.data.embeds).toBeUndefined();
		expect(hidden.data.content).not.toContain("Alpha");
	});

	test("someone else's private profile answers like a member who does not exist", async () => {
		const { run } = setup();
		// Hidden shares, but the profile is private.
		const byUser = await run(command("rank", ID.nobody, user(ID.hidden)));
		expect(byUser.data.flags).toBe(64);
		expect(byUser.data.embeds).toBeUndefined();
		expect(byUser.data.content).not.toContain("Hidden");
		expect(byUser.data.content).not.toMatch(STEAM_ID);
		const unknownUser = await run(command("rank", ID.alpha, user(ID.nobody)));
		expect(byUser.data.content.replaceAll(ID.hidden, "ID")).toBe(
			unknownUser.data.content.replaceAll(ID.nobody, "ID")
		);

		const byName = await run(command("rank", ID.nobody, player("Hidden")));
		expect(byName.data.flags).toBe(64);
		expect(byName.data.embeds).toBeUndefined();
		const unknownName = await run(
			command("rank", ID.nobody, player("nobody-here"))
		);
		expect(unknownName.data.content).toContain("No player found");
		expect(byName.data.content.replaceAll("Hidden", "NAME")).toBe(
			unknownName.data.content.replaceAll("nobody\\-here", "NAME")
		);

		// The owner still sees their own numbers, in a reply only they can see.
		const own = await run(command("rank", ID.hidden));
		expect(own.data.flags).toBe(64);
		expect(own.data.embeds[0].title).toBe("Hidden");
	});

	test("player= finds a public player by name, whatever their sharing setting", async () => {
		const { run, calls } = setup();
		const res = await run(command("rank", ID.nobody, player("Alpha")));
		expect(res.data.embeds[0].title).toBe("Alpha");
		expect(calls).toEqual(["player:Alpha"]);
	});

	test("a user option that is not a Discord id never reaches the backend", async () => {
		const { run, calls } = setup();
		const res = await run(
			command("rank", ID.nobody, user("1/../../players?q=x"))
		);
		expect(res.data.flags).toBe(64);
		expect(calls).toHaveLength(0);
	});
});

describe("sharing", () => {
	test("without an option shows the caller's own setting, privately", async () => {
		const { run, calls } = setup();
		const off = await run(command("sharing", ID.alpha));
		expect(calls.at(-1)).toBe(`sharing:${ID.alpha}`);
		expect(off.data.flags).toBe(64);
		expect(off.data.content).toContain("Sharing is off");
		// Nothing chosen: chat may still show them, so the reply points there.
		expect(off.data.content).toContain("Settings, Connections");
		const on = await run(command("sharing", ID.bravo));
		expect(on.data.flags).toBe(64);
		expect(on.data.content).toContain("Sharing is on");
		expect(calls.some((c) => c.startsWith("setSharing"))).toBe(false);
	});

	test("changes only the caller's own setting, whatever else the request names", async () => {
		const { run, calls, shared } = setup();
		await run(
			command("sharing", ID.alpha, [...state("on"), ...user(ID.bravo)])
		);
		expect(calls).toEqual([`setSharing:${ID.alpha}:true`]);
		expect(shared.has(ID.alpha)).toBe(true);
		await run(
			command("sharing", ID.alpha, [...state("off"), ...user(ID.bravo)])
		);
		expect(shared.has(ID.alpha)).toBe(false);
		expect(shared.has(ID.bravo)).toBe(true);
	});

	test("a value other than on or off changes nothing", async () => {
		const { run, calls, shared } = setup();
		for (const value of ["maybe", "ON", "", true, 1, null]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await run(command("sharing", ID.alpha, state(value)));
			expect(res.data.flags).toBe(64);
			expect(res.data.content).toBe("Choose On or Off.");
		}
		expect(calls).toHaveLength(0);
		expect(shared.has(ID.alpha)).toBe(false);
	});

	test("an unlinked caller is told to link first and shares nothing", async () => {
		const { run, shared } = setup();
		for (const options of [undefined, state("on")]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await run(command("sharing", ID.nobody, options));
			expect(res.data.flags).toBe(64);
			expect(res.data.content).toContain("not linked");
			expect(res.data.components[0].components[0].url).toBe(
				`${SITE}/settings/connections`
			);
		}
		expect(shared.has(ID.nobody)).toBe(false);
	});
});

describe("link and unlink", () => {
	test("/link shows the linked account; /unlink removes only the caller's link", async () => {
		const { run, calls, links, shared } = setup();
		const linked = await run(command("link", ID.bravo));
		expect(linked.data.flags).toBe(64);
		expect(linked.data.content).toContain("linked to");
		expect(linked.data.content).toContain("\\@everyone");
		expect(linked.data.content).toContain("/sharing");

		const gone = await run(
			// An option naming someone else is ignored: /unlink has no options.
			command("unlink", ID.bravo, user(ID.alpha))
		);
		expect(gone.data.content).toContain("no longer linked");
		expect(calls.at(-1)).toBe(`unlink:${ID.bravo}`);
		expect(links.has(ID.bravo)).toBe(false);
		expect(links.has(ID.alpha)).toBe(true);
		// The sharing choice goes with the link.
		expect(shared.has(ID.bravo)).toBe(false);

		const again = await run(command("unlink", ID.bravo));
		expect(again.data.content).toContain("not linked");

		const notLinked = await run(command("link", ID.bravo));
		expect(notLinked.data.content).toContain("Settings > Connections");
	});

	test("/unlink tells a banned player that the link stays, and where to appeal", async () => {
		const { backend, run } = setup();
		backend.unlink = () =>
			Promise.reject(new BackendError("backend answered 403", 403));
		const res = await run(command("unlink", ID.bravo));
		expect(res.data.flags).toBe(64);
		expect(res.data.content).toContain("banned");
		expect(res.data.content).toContain("/banned");
	});

	test("the owner of a private profile can see their own link", async () => {
		const { run } = setup();
		const res = await run(command("link", ID.hidden));
		expect(res.data.content).toContain("Hidden");
	});

	test("/link does not promise that chat shows a private profile", async () => {
		const { run } = setup();
		for (const id of [ID.hidden, ID.nobody]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other on purpose
			const res = await run(command("link", id));
			expect(res.data.content).toContain(
				"shows as your Titan player, unless your profile is private or you turn that off"
			);
		}
	});
});

describe("dispatch", () => {
	test("PING gets PONG; unknown and inherited names get a private notice", async () => {
		const { run } = setup();
		expect(await run(ping())).toEqual({ type: 1 } as never);
		expect((await run(command("nope", ID.nobody))).data.flags).toBe(64);
		expect((await run(command("constructor", ID.nobody))).data.content).toBe(
			"Unknown command."
		);
		expect((await run({ ...ping(), type: 3 })).data.flags).toBe(64);
	});

	test("in a DM (caller in `user`, no guild_id) every command answers as in a server", async () => {
		// A DM carries the caller as `user` and has no guild_id (or a null one).
		const inDm = [{ guild_id: undefined }, { guild_id: null }].map((where) => ({
			...where,
			member: undefined,
			user: { id: ID.alpha },
		}));
		const cases = [
			["leaderboard", undefined],
			["rank", undefined],
			["rank", user(ID.bravo)],
			["rank", player("Bravo [x](https://e.x) @everyone")],
			["link", undefined],
			["sharing", undefined],
			["sharing", state("off")],
			["unlink", undefined],
		] as const;
		for (const over of inDm) {
			const server = setup();
			const dm = setup();
			for (const [name, options] of cases) {
				const opts = options ? [...options] : undefined;
				// biome-ignore lint/performance/noAwaitInLoops: sequential by design
				const inServer = await server.run(command(name, ID.alpha, opts));
				const inDmRes = await dm.run(command(name, ID.alpha, opts, over));
				expect(inDmRes).toEqual(inServer);
				expect(inDmRes.data.content ?? "").not.toContain("only inside");
			}
			// The same backend calls, all for the caller's own id from `user`.
			expect(dm.calls).toEqual(server.calls);
			expect(dm.calls).toContain(`linked:${ID.alpha}:true`);
			expect(dm.calls).toContain(`unlink:${ID.alpha}`);
		}
	});

	test("an interaction with neither member nor user cannot act for anyone", async () => {
		const { run, calls } = setup();
		const nobody = { guild_id: undefined, member: undefined, user: undefined };
		for (const name of ["link", "unlink", "sharing"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await run(command(name, ID.alpha, undefined, nobody));
			expect(res.data.flags).toBe(64);
			expect(res.data.content).toBe("Could not read your Discord account.");
		}
		expect(calls).toHaveLength(0);
	});

	test("a backend failure becomes a private notice and is reported once", async () => {
		const fake = fakeBackend();
		fake.backend.leaderboard = () =>
			Promise.reject(new BackendError("backend timed out"));
		const handle = createCommands({
			backend: fake.backend,
			color: 0,
			siteName: "Hype",
			siteUrl: SITE,
		});
		const errors: string[] = [];
		const res = await handle(
			interactionSchema.parse(command("leaderboard", ID.nobody)),
			(err, name) => errors.push(`${name}:${(err as Error).message}`)
		);
		expect(res.data?.flags).toBe(64);
		expect(res.data?.content).toContain("Try again");
		expect(errors).toEqual(["leaderboard:backend timed out"]);
	});

	test("an interaction without a valid user id, interaction id or server id is refused by the schema", () => {
		const parses = (over: Record<string, unknown>, discordId = ID.alpha) =>
			interactionSchema.safeParse(command("unlink", discordId, undefined, over))
				.success;
		expect(parses({})).toBe(true);
		expect(parses({}, "1 OR 1=1")).toBe(false);
		expect(parses({ id: undefined })).toBe(false);
		expect(parses({ id: "abc" })).toBe(false);
		expect(parses({ guild_id: "../x" })).toBe(false);
	});
});

describe("escapeName", () => {
	test("escapes markdown, mentions and emoji codes, trims long names", () => {
		expect(escapeName("**bold** <@1> :x:")).toBe(
			"\\*\\*bold\\*\\* \\<\\@1\\> \\:x\\:"
		);
		expect(escapeName("a".repeat(40))).toHaveLength(32);
		expect(escapeName("   ")).toBe("Unnamed");
	});

	test("drops direction overrides and invisible fillers, keeps emoji joiners", () => {
		// U+202E turns the rest of the line around: "exe.gpj" would read "jpg.exe".
		expect(escapeName("Admin\u202Eexe.gpj")).toBe("Adminexe.gpj");
		expect(escapeName("a\u200Bb\u2066c\u2069\u200F\uFEFFd\u061C")).toBe("abcd");
		expect(escapeName("\u202A\u202B\u202C\u202D\u2060")).toBe("Unnamed");
		expect(escapeName("x\u200Dy")).toBe("x\u200Dy");
	});
});

describe("definitions", () => {
	test("every registered command has a handler and fits Discord's limits", async () => {
		const { run } = setup();
		for (const def of COMMAND_DEFINITIONS) {
			expect(def.name).toMatch(COMMAND_NAME);
			expect(def.description.length).toBeLessThanOrEqual(100);
			for (const opt of "options" in def ? def.options : []) {
				expect(opt.name).toMatch(COMMAND_NAME);
				expect(opt.description.length).toBeLessThanOrEqual(100);
			}
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await run(command(def.name, ID.alpha));
			expect(res.data.content).not.toBe("Unknown command.");
		}
	});

	test("every command works everywhere: contexts [0, 1, 2], integration_types [0, 1]", () => {
		expect(COMMAND_DEFINITIONS.map((d) => d.name)).toEqual([
			"leaderboard",
			"rank",
			"profile",
			"season",
			"contracts",
			"challenge",
			"guild",
			"item",
			"market",
			"inventory",
			"wallet",
			"events",
			"servers",
			"bug",
			"ticket",
			"link",
			"unlink",
			"sharing",
			"help",
		]);
		for (const def of COMMAND_DEFINITIONS) {
			expect(def.contexts).toEqual([0, 1, 2]);
			expect(def.integration_types).toEqual([0, 1]);
		}
		// What register.ts sends to Discord carries both fields on every command.
		const sent = JSON.parse(JSON.stringify(COMMAND_DEFINITIONS)) as {
			contexts: number[];
			integration_types: number[];
		}[];
		expect(sent).toHaveLength(COMMAND_DEFINITIONS.length);
		for (const def of sent) {
			expect(def.contexts).toEqual([0, 1, 2]);
			expect(def.integration_types).toEqual([0, 1]);
		}
	});

	test("/sharing offers exactly On and Off, and the option is not required", () => {
		const sharing = COMMAND_DEFINITIONS.find((d) => d.name === "sharing");
		expect(sharing && "options" in sharing ? sharing.options : []).toEqual([
			{
				choices: [
					{ name: "On", value: "on" },
					{ name: "Off", value: "off" },
				],
				description: expect.any(String),
				name: "state",
				required: false,
				type: 3,
			},
		]);
	});
});
