/// <reference types="bun" />

// "I want to play this" (#1922, #2202) as the server draws it: the button in
// each of its states, who is named, and Join on the banner and the notice.
import { afterAll, describe, expect, test } from "bun:test";
import {
	INTERESTED_NEEDED,
	INTERESTED_NOTICE,
	type InterestedJoin,
	type InterestedState,
	type InterestedTarget,
	interestedKey,
} from "@hype/contracts/interested";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { nobodyYet } from "@/components/servers/interested/interested-model";
import { useSetInterested } from "@/components/servers/interested/use-interested";
import { WantBlock } from "@/components/servers/interested/want-block";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { ContractWant } from "./contract-want";
import { InterestedAnswer } from "./interested-answer";
import { InterestedJoin as Join } from "./interested-join";
import { WantBlock as PageWantBlock } from "./want-later";

const TARGET: InterestedTarget = { kind: "mode", playlist: "mvm-x1000" };
const KEY = interestedKey(TARGET);
const CONNECT = "steam://connect/203.0.113.10:27015";
const STATE: InterestedState = nobodyYet(
	{
		map: "",
		needed: INTERESTED_NEEDED,
		note: "",
		target: KEY,
		title: "MvM x1000",
	},
	"mode"
);
const READY: InterestedJoin = {
	connectUrl: CONNECT,
	play: null,
	server: "MvM x1000 #2",
	state: "ready",
	title: "MvM x1000",
};

function html(
	node: ReactNode,
	{
		join = READY,
		signedIn = true,
		state = {},
	}: {
		join?: InterestedJoin;
		signedIn?: boolean;
		state?: Partial<InterestedState>;
	} = {}
) {
	const client = new QueryClient();
	const row = { ...STATE, ...state };
	client.setQueryData(["servers", "interested", KEY], row);
	client.setQueryData(["servers", "interested", "list"], { items: [] });
	client.setQueryData(["servers", "interested-join", KEY], join);
	client.setQueryData(["servers", "challenge-targets"], {
		missions: {},
		on: true,
		places: [{ maps: ["pl_upward"], modes: ["Payload"] }],
		servers: [],
	});
	client.setQueryData(
		ME_QUERY_KEY,
		signedIn ? { profile: { steamId: "76561198000000002" } } : null
	);
	return renderToStaticMarkup(
		<SearchParamsContext.Provider value={new URLSearchParams()}>
			<QueryClientProvider client={client}>{node}</QueryClientProvider>
		</SearchParamsContext.Provider>
	);
}
const block = (options?: Parameters<typeof html>[1]) =>
	html(<WantBlock target={TARGET} />, options);

describe("the button", () => {
	test("says what it is about, how it works and how many are needed", () => {
		const page = block();
		expect(page).toContain('aria-label="I want to play this: MvM x1000"');
		expect(page).toContain(`At ${INTERESTED_NEEDED} players`);
		expect(page).toContain(`${INTERESTED_NEEDED} players needed`);
	});

	test("asks a signed-out player to sign in", () => {
		const page = block({ signedIn: false, state: { count: 1, hidden: 1 } });
		expect(page).toContain("/api/auth/steam/sign-in");
		expect(page).toContain("Me too");
		expect(
			block({ signedIn: false, state: { count: INTERESTED_NEEDED } })
		).toContain("/api/auth/steam/sign-in");
	});

	test("shows nothing where no server can run it", () => {
		expect(block({ state: { available: false } })).toBe("");
	});

	test("holds no place on a page that knows no server can run it", () => {
		const page = (available: boolean) =>
			PageWantBlock({
				initial: { ...STATE, available },
				target: TARGET,
			});
		expect(page(false)).toBeNull();
		expect(page(true)).not.toBeNull();
	});

	test("switches off, and is Join now once there are enough", () => {
		const mine = { count: 2, mine: true, on: "pick" } as const;
		expect(block({ state: mine })).toContain('aria-pressed="true"');
		const full = block({ state: { ...mine, count: INTERESTED_NEEDED } });
		expect(full).toContain('aria-label="Join now: MvM x1000"');
		expect(full).toContain('aria-label="Take me off the list: MvM x1000"');
	});

	test("Playing now is as high as the button on the Play page's card", () => {
		const card = html(<WantBlock look="lobby" target={TARGET} />, {
			state: { count: 1, on: "playing" },
		});
		expect(card).toContain("min-h-11");
		expect(card).toContain("Playing now");
		expect(card).toContain("1 player waiting to play");
		expect(card).not.toContain("needed");
	});

	test("counts private profiles without a name", () => {
		const page = block({ state: { count: 3, hidden: 3 } });
		expect(page).toContain("+3");
		expect(page).toContain("3 with a private profile");
	});
});

describe("on a contract", () => {
	const contract = (pattern: string | null, progress = 0) =>
		html(
			<ContractWant
				contract={{
					mode: "all",
					tasks: [
						{
							goal: 5,
							progress,
							rule: {
								filter: pattern
									? { maps: { any: [{ match: "exact", pattern }] } }
									: null,
							},
						},
					],
				}}
				id="0123456789abcdef01234567"
				title="Win a round"
			/>
		);

	test("shows while it is open and we have a place for it", () => {
		expect(contract(null)).toContain("I want to play this: Win a round");
		expect(contract("pl_upward")).toContain("I want to play this");
		expect(contract("pl_nowhere")).toBe("");
		expect(contract(null, 5)).toBe("");
	});
});

describe("the tap (#1533)", () => {
	const realFetch = globalThis.fetch;
	afterAll(() => {
		globalThis.fetch = realFetch;
	});

	test("shows before the server answers and goes back when it refuses", async () => {
		const client = new QueryClient();
		const key = ["servers", "interested", KEY];
		const now = () => client.getQueryData<InterestedState>(key);
		client.setQueryData(key, STATE);
		const whileSaving: unknown[] = [];
		globalThis.fetch = (() => {
			whileSaving.push(now());
			return Promise.resolve(
				Response.json({ error: { code: "NO", message: "No" } }, { status: 409 })
			);
		}) as unknown as typeof fetch;
		const taps: ReturnType<typeof useSetInterested>[] = [];
		const Tap = () => {
			taps.push(useSetInterested());
			return null;
		};
		client.setQueryData(ME_QUERY_KEY, null);
		renderToStaticMarkup(
			<QueryClientProvider client={client}>
				<Tap />
			</QueryClientProvider>
		);
		const saving = taps[0]?.save.mutateAsync({
			on: true,
			state: STATE,
			steamId: null,
		});
		await expect(saving).rejects.toThrow("No");
		expect(whileSaving).toHaveLength(1);
		expect(whileSaving[0]).toMatchObject({ count: 1, mine: true });
		expect(now()).toEqual(STATE);
	});
});

describe("the notification", () => {
	const answer = (over: { createdAt?: string; type?: string } = {}) =>
		html(
			<InterestedAnswer
				notice={{
					createdAt: new Date().toISOString(),
					href: `/servers?join=${encodeURIComponent(KEY)}`,
					type: INTERESTED_NOTICE,
					...over,
				}}
				onAnswered={() => undefined}
			/>
		);

	test("joins the server where they meet", () => {
		expect(answer()).toContain(`href="${CONNECT}"`);
		expect(answer()).toContain("Join MvM x1000 #2");
	});

	test("is plain history later, and other notifications get no Join", () => {
		expect(answer({ createdAt: "2026-01-01T00:00:00.000Z" })).toBe("");
		expect(answer({ type: "lfg.invite" })).toBe("");
	});

	test("says to wait while the server gets ready", () => {
		const wait = (state: InterestedJoin["state"]) =>
			html(<Join target={TARGET} />, {
				join: { ...READY, connectUrl: "", server: "", state },
			});
		expect(wait("starting")).toContain("A server is getting ready");
		expect(wait("full")).toContain("Every server is full");
		expect(wait("none")).toBe("");
	});
});
