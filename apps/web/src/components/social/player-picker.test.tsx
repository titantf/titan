/// <reference types="bun" />
// What the picker of a group says when it has nobody to offer (#6693): friends
// who are all in the group already are not "No friends yet", and a search that
// failed can be tried again.
import { afterEach, describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { useMentionSearch } from "@/components/core/mention-picker/use-mention-search";
import { type FollowRow, followKeys } from "@/components/social/follow-queries";
import {
	FoundRows,
	FriendRows,
} from "@/components/social/messages/groups/player-picker";
import { SAMPLE_FOLLOWS } from "@/components/social/social-samples";

const VIEWER = "76561198000000900";
const FRIENDS = SAMPLE_FOLLOWS.slice(0, 2);
const [FIRST, SECOND] = FRIENDS.map(({ player }) => player.name);

const ROWS = {
	full: false,
	onToggle: () => undefined,
	picked: new Set<string>(),
};

const draw = (client: QueryClient, node: ReactNode) =>
	renderToStaticMarkup(
		<QueryClientProvider client={client}>{node}</QueryClientProvider>
	);

/** The friends part of the picker, without the players in `inGroup`. */
function friendsPart(friends: FollowRow[], inGroup: FollowRow[]) {
	const client = new QueryClient();
	client.setQueryData(followKeys.friends(VIEWER), {
		pageParams: [undefined],
		pages: [{ items: friends, nextCursor: null }],
	});
	const exclude = new Set(inGroup.map(({ player }) => player.steamId));
	return draw(
		client,
		<FriendRows {...ROWS} exclude={exclude} steamId={VIEWER} />
	);
}

describe("the friends to pick from", () => {
	test("are those who are not in the group", () => {
		const html = friendsPart(FRIENDS, FRIENDS.slice(0, 1));
		expect(html).toContain(String(SECOND));
		expect(html).not.toContain(String(FIRST));
	});

	test("it says so when all of them are in the group already", () => {
		const html = friendsPart(FRIENDS, FRIENDS);
		expect(html).toContain("No friends left to add");
		expect(html).not.toContain("No friends yet");
	});

	test("a player without friends reads that", () => {
		const html = friendsPart([], []);
		expect(html).toContain("No friends yet");
		expect(html).not.toContain("No friends left to add");
	});
});

describe("a search that failed", () => {
	const realFetch = globalThis.fetch;

	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	/** The browser after the search for `zz` got no answer. */
	async function failedSearch() {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false, retryOnMount: false } },
		});
		await client.prefetchQuery({
			queryFn: () => Promise.reject(new Error("no answer")),
			queryKey: ["mention-search", "zz"],
		});
		return client;
	}

	test("has a button to try again", async () => {
		const html = draw(
			await failedSearch(),
			<FoundRows {...ROWS} exclude={new Set()} query="zz" />
		);
		expect(html).toContain("search for players");
		expect(html).toContain("Retry");
	});

	test("asks for the same name again", async () => {
		const got: ReturnType<typeof useMentionSearch>[] = [];
		const Probe = () => {
			got.push(useMentionSearch("zz"));
			return null;
		};
		draw(await failedSearch(), <Probe />);
		expect(got[0]?.state).toBe("error");
		const asked = new Promise<string>((resolve) => {
			globalThis.fetch = ((path: string) => {
				resolve(path);
				return Promise.resolve(Response.json({ items: [] }));
			}) as unknown as typeof fetch;
		});
		got[0]?.retry();
		expect(await asked).toContain("q=zz");
	});
});
