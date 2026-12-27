// Every command, asked when titan.tf is down and by a member whose Discord is
// linked to no account (#2206). A command added to the definitions without a
// row here fails the first test.
import { describe, expect, test } from "bun:test";

import { type Backend, httpBackend } from "../src/backend";
import { COMMAND_DEFINITIONS } from "../src/definitions";
import { ID } from "./fixtures";
import { bot } from "./game-bot";

type Options = { name: string; type: number; value: unknown }[];

const text = (name: string, value: string) => ({ name, type: 3, value });
const TAG = text("tag", "TTN");
const ACCEPT = { name: "accept", type: 5, value: true };
const BRAVO = { name: "user", type: 6, value: ID.bravo };

/** A command, its options, and what it is about. */
interface Row {
	name: string;
	/** What a member with no linked account reads; null: their account is not needed. */
	notLinked: RegExp | null;
	options?: Options;
}

const NOT_LINKED = /not linked|To link your Discord/;

const ROWS: Row[] = [
	{ name: "leaderboard", notLinked: null },
	{ name: "rank", notLinked: NOT_LINKED },
	{ name: "rank", notLinked: null, options: [BRAVO] },
	{ name: "rank", notLinked: null, options: [text("player", "Alpha")] },
	{ name: "profile", notLinked: NOT_LINKED },
	{ name: "profile", notLinked: null, options: [BRAVO] },
	{ name: "season", notLinked: null },
	{ name: "contracts", notLinked: NOT_LINKED },
	{ name: "challenge", notLinked: null },
	{ name: "guild", notLinked: null, options: [TAG] },
	{ name: "guild", notLinked: NOT_LINKED, options: [TAG, ACCEPT] },
	{ name: "item", notLinked: null, options: [text("name", "Hat")] },
	{ name: "market", notLinked: null, options: [text("name", "Hat")] },
	{ name: "inventory", notLinked: NOT_LINKED },
	{ name: "wallet", notLinked: NOT_LINKED },
	{ name: "events", notLinked: null },
	{ name: "servers", notLinked: null },
	{ name: "bug", notLinked: /Settings > Connections/ },
	{ name: "ticket", notLinked: /Settings > Connections/ },
	{ name: "link", notLinked: NOT_LINKED },
	{ name: "unlink", notLinked: NOT_LINKED },
	{ name: "sharing", notLinked: NOT_LINKED },
	{ name: "sharing", notLinked: NOT_LINKED, options: [text("state", "on")] },
	{ name: "help", notLinked: null },
];

const label = ({ name, options = [] }: Row) =>
	[`/${name}`, ...options.map((o) => `${o.name}:${o.value}`)].join(" ");

/** `/help` lists the commands and asks titan.tf nothing. */
const ASKING = ROWS.filter((row) => row.name !== "help");

const named = (name: string) => Object.assign(new Error("secret"), { name });

/** The ways titan.tf can be down, as the bot's HTTP client meets them. */
const DOWN: Record<string, () => Promise<Response>> = {
	"a page that is no answer": () =>
		Promise.resolve(new Response("<html>Bad gateway</html>")),
	"no answer in time": () => Promise.reject(named("TimeoutError")),
	"no connection": () => Promise.reject(named("TypeError")),
	"status 500": () => Promise.resolve(new Response("{}", { status: 500 })),
	"status 503": () => Promise.resolve(new Response("", { status: 503 })),
};

const deadBackend = (answer: () => Promise<Response>): Backend =>
	httpBackend({
		baseUrl: "https://api.test",
		fetch: answer as unknown as typeof fetch,
		timeoutMs: 2500,
		token: "test-token",
	});

test("every command has a row", () => {
	expect([...new Set(ROWS.map((row) => row.name))].sort()).toEqual(
		COMMAND_DEFINITIONS.map((command) => command.name).sort()
	);
});

describe.each(Object.entries(DOWN))("titan.tf is down: %s", (_how, answer) => {
	test.each(ASKING.map((row) => [label(row), row] as const))(
		"%s says to try again, to the member only",
		async (_label, { name, options }) => {
			const { run } = bot(deadBackend(answer));
			const got = await run(name, ID.alpha, options);
			expect(got.private).toBe(true);
			expect(got.content).toBe("Something went wrong. Try again in a minute.");
			expect(got.embed).toBeUndefined();
		}
	);

	test("/help still lists the commands", async () => {
		const { run } = bot(deadBackend(answer));
		const got = await run("help");
		expect(got.content ?? got.embed?.description).toContain("/rank");
	});
});

describe("a member with no linked account", () => {
	const missing = () => Promise.resolve({ status: "not_linked" as const });
	const over: Partial<Backend> = {
		acceptGuildInvite: missing,
		contracts: missing,
		inventory: missing,
		wallet: missing,
	};

	test.each(ROWS.map((row) => [label(row), row] as const))(
		"%s answers",
		async (_label, { name, notLinked, options }) => {
			const { calls, run } = bot(over);
			const got = await run(name, ID.nobody, options);
			const said = got.content ?? got.embed?.title ?? "";
			expect(said).not.toBe("");
			expect(said).not.toContain("Something went wrong");
			if (notLinked) {
				expect(got.private).toBe(true);
				expect(said).toMatch(notLinked);
			} else {
				expect(said).not.toMatch(NOT_LINKED);
			}
			expect(calls.filter((c) => c.startsWith("openTicket"))).toEqual([]);
		}
	);
});
