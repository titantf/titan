/// <reference types="bun" />
// A vote or a favourite shows on every page that has it, also on one that the
// router kept from before and draws again on Back.
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FavouriteButton } from "./favourite-button";
import { isNews, type Shared, withNews } from "./shared-choice";
import { VoteControl } from "./vote-control";

const ENDPOINT = "/api/workshop/submissions/65f000000000000000000001/favourite";
const PATH = "/api/workshop/submissions/65f000000000000000000001/vote";

const draw = (client: QueryClient, node: ReactNode) =>
	renderToStaticMarkup(
		<QueryClientProvider client={client}>{node}</QueryClientProvider>
	);

describe("numbers from the server", () => {
	const shared: Shared<string> = { seen: ["a", "b"], state: "mine" };

	test("a page put on the screen with numbers seen before is an old page", () => {
		expect(isNews(shared, "a", null)).toBe(false);
		expect(isNews(shared, "b", null)).toBe(false);
		expect(isNews(shared, "c", null)).toBe(true);
	});

	test("numbers that change on the screen are new, also back to old ones", () => {
		expect(isNews(shared, "a", "b")).toBe(true);
		expect(isNews(shared, "c", "b")).toBe(true);
		// Unchanged, or passed on by another control already.
		expect(isNews(shared, "a", "a")).toBe(false);
		expect(isNews(shared, "b", "a")).toBe(false);
	});

	test("new ones replace the state and are the newest seen", () => {
		expect(withNews(shared, "c", "theirs")).toEqual({
			seen: ["a", "b", "c"],
			state: "theirs",
		});
		expect(withNews(shared, "a", "theirs").seen).toEqual(["b", "a"]);
	});
});

describe("a list drawn again on Back", () => {
	test("keeps the star that was pressed on the item's page", () => {
		const card = (
			<FavouriteButton
				endpoint={ENDPOINT}
				initialCount={3}
				initialFavourited={false}
				what="Sandvich"
			/>
		);
		expect(draw(new QueryClient(), card)).toContain('aria-pressed="false"');

		const client = new QueryClient();
		client.setQueryData(["favourite", ENDPOINT], {
			seen: ["false:3"],
			state: { count: 4, on: true },
		});
		const html = draw(client, card);
		expect(html).toContain('aria-pressed="true"');
		expect(html).toContain("Favourited");
	});

	test("keeps the vote, also when newer numbers came in between", () => {
		const client = new QueryClient();
		client.setQueryData(["vote", PATH], {
			seen: ["0:3:0", "1:4:0"],
			state: { downvotes: 0, myVote: 1, upvotes: 4 },
		});
		const html = draw(
			client,
			<VoteControl
				initial={{ downvotes: 0, myVote: 0, upvotes: 3 }}
				path={PATH}
				submissionId="65f000000000000000000001"
			/>
		);
		expect(html).toContain("Votes: 4 up, 0 down");
		expect(html).toContain('aria-pressed="true"');
	});

	test("numbers never seen before win", () => {
		const client = new QueryClient();
		client.setQueryData(["vote", PATH], {
			seen: ["0:3:0"],
			state: { downvotes: 0, myVote: 1, upvotes: 4 },
		});
		const html = draw(
			client,
			<VoteControl
				initial={{ downvotes: 1, myVote: 1, upvotes: 9 }}
				path={PATH}
				submissionId="65f000000000000000000001"
			/>
		);
		expect(html).toContain("Votes: 9 up, 1 down");
	});
});
