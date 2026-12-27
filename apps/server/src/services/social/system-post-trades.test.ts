// The headline of a "posted a trade" post with the cards of its trades (#1369).
import { describe, expect, test } from "bun:test";

import { describeSystemPost } from "./system-post-describe";

describe("describeSystemPost with trades", () => {
	test("its cards replace the tiles and the names, and open the trade", () => {
		const side = { list: [{ name: "Gems" }], more: 0 };
		const trade = (href: string) => ({
			closed: false,
			has: side,
			href,
			id: href,
			wants: side,
		});
		const read = (count: number, ...hrefs: string[]) =>
			describeSystemPost(
				"trade_posted",
				{ count, things: [{ id: "a1", name: "Old Hat" }], total: 1 },
				{
					actorName: "Ana",
					items: { list: [], more: 1 },
					postId: "65f0000000000000000000a1",
					trades: hrefs.map(trade),
				}
			);
		const one = read(1, "/outpost/a1");
		expect(one).toMatchObject({ href: "/outpost/a1", subtitle: "" });
		expect(one?.items).toBeUndefined();
		expect(one?.trades).toHaveLength(1);
		expect(read(2, "/outpost/a1", "/outpost/a2")?.href).toBe("/outpost");
		expect(read(2, "/outpost/a1", "/market/posts/a2")?.href).toBe(
			"/outpost?kind=titan"
		);
		// Two deleted trades of titan's items link to their list, not to TF2's.
		expect(read(2, "/outpost?kind=titan", "/outpost?kind=titan")?.href).toBe(
			"/outpost?kind=titan"
		);
	});
});
