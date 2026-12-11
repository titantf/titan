// r5: thread comments, the forum feed and the inventory page through the
// query cache (native-forum-pagination-bypasses-query,
// native-inventory-truncated-200).
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { readStore } from "../support/network";
import { seen, visit } from "../support/screen";

/** Tap the list's "Load more" footer (if shown) until `done()`. */
async function loadMoreUntil(page: Page, done: () => boolean) {
	const more = page
		.getByRole("button", { name: "Load more" })
		.filter({ visible: true });
	await expect
		.poll(
			async () => {
				if (!done() && (await more.count()) > 0) {
					// Bounded: the footer goes away once the last page loaded.
					await more
						.first()
						.click({ timeout: 2000 })
						.catch(() => undefined);
				}
				return done();
			},
			{ timeout: 15_000 }
		)
		.toBe(true);
}

export function pagedLists() {
	test("thread comments and the forum feed page through the query cache (native-forum-pagination-bypasses-query)", async ({
		page,
	}) => {
		const cursors: string[] = [];
		await page.route(/\/api\/forum\/threads(?:\?|$)/u, async (route) => {
			const url = new URL(route.request().url());
			const cursor = url.searchParams.get("cursor");
			// The API answers a cursor it did not issue with 400 INVALID_CURSOR:
			// page two is page one, renamed.
			url.searchParams.delete("cursor");
			const response = await route.fetch({ url: url.toString() });
			const body = (await response.json()) as {
				items: Record<string, unknown>[];
				nextCursor: string | null;
			};
			if (cursor === "r5-feed-2") {
				cursors.push(cursor);
				const [first] = body.items;
				return route.fulfill({
					json: {
						...body,
						items: [
							{ ...first, id: "f".repeat(24), title: "Thread from page two" },
						],
						nextCursor: null,
					},
				});
			}
			return route.fulfill({ json: { ...body, nextCursor: "r5-feed-2" } });
		});
		await visit(page, "/forum");
		await expect(seen(page, /Server crash during boss wave/u)).toBeVisible();
		// Page 2 loads at the end of the list, or from the footer button.
		await loadMoreUntil(page, () => cursors.length > 0);
		await expect(seen(page, "Thread from page two")).toBeAttached();
		await page.waitForTimeout(1500); // persister throttle
		const { cache } = await readStore(page);
		expect(cache, "page 2 is in the persisted query cache").toContain(
			"Thread from page two"
		);
		await page.unroute(/\/api\/forum\/threads(?:\?|$)/u);

		// Comments: the second page (cursor) is requested and rendered.
		await page.route(
			/\/api\/forum\/threads\/[^/]+\/comments/u,
			async (route) => {
				const url = new URL(route.request().url());
				const response = await route.fetch();
				const body = (await response.json()) as Record<string, unknown>;
				if (url.searchParams.get("cursor") === "r5-comments-2") {
					return route.fulfill({
						json: {
							items: [
								{
									author: {
										avatar: "",
										badge: null,
										id: "a".repeat(24),
										name: "Pager",
										nameColor: "",
										posts: 1,
										steamId: "76561198000000000",
									},
									canDelete: false,
									createdAt: new Date().toISOString(),
									html: "<p>Comment from page two</p>",
									id: "c".repeat(24),
									legacyId: null,
									liked: false,
									likes: 0,
									parentId: null,
									replies: [],
								},
							],
							nextCursor: null,
							total: 101,
						},
					});
				}
				return route.fulfill({
					json: { ...body, nextCursor: "r5-comments-2" },
				});
			}
		);
		await visit(page, "/forum");
		await seen(page, /Server crash during boss wave/u).click();
		await expect(page).toHaveURL(/\/forum\/\w+/u);
		// The first page says there is more: the footer offers it.
		await page
			.getByRole("button", { name: "Load more" })
			.filter({ visible: true })
			.click();
		await expect(seen(page, "Comment from page two")).toBeVisible();
	});

	test("inventory pages past the first request (native-inventory-truncated-200)", async ({
		page,
	}) => {
		const pages: string[] = [];
		await page.route(/\/api\/inventory\/users\/me\/items/u, async (route) => {
			const url = new URL(route.request().url());
			const response = await route.fetch();
			const body = (await response.json()) as {
				items: Record<string, unknown>[];
				page: number;
				pages: number;
			};
			pages.push(url.searchParams.get("page") ?? "1");
			if (url.searchParams.get("page") === "2") {
				const [first] = body.items;
				return route.fulfill({
					json: {
						...body,
						items: [{ ...first, id: "e".repeat(24), name: "Paged Item" }],
						page: 2,
						pages: 2,
					},
				});
			}
			return route.fulfill({ json: { ...body, pages: 2 } });
		});
		await visit(page, "/inventory");
		await expect(seen(page, /Fire Trail/u)).toBeVisible();
		await loadMoreUntil(page, () => pages.includes("2"));
		await expect(seen(page, "Paged Item")).toBeAttached();
	});
}
