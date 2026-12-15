// The poster's name from a Steam announcement page's byline.
//   cd apps/server && bun test src/services/updates/steam-author.test.ts
import { describe, expect, test } from "bun:test";

import { AUTHOR_MAX, fetchSteamAuthor, parseByline } from "./steam-author";
import type { SteamFetch } from "./steam-client";

/** The byline as steamcommunity.com serves it (post 860561626173798983). */
const BYLINE = `<div class="announcement_byline">
					24 Apr, 2016 @ 5:42am					- <a href="https://steamcommunity.com/id/my3t" class="whiteLink" data-miniprofile="39738593">myst</a>				</div>
<a class="hoverunderline commentthread_author_link" href="https://steamcommunity.com/id/stonemans">stoneman</a>`;

const page = (name: string) =>
	`<html><body><div class="announcement_byline"> 1 Jan @ 1:00am - <a href="#" class="whiteLink">${name}</a></div></body></html>`;

describe("parseByline", () => {
	test("the byline's link text, not a commenter's", () => {
		expect(parseByline(BYLINE)).toBe("myst");
	});

	test("entities decoded, spaces folded, control characters dropped", () => {
		expect(parseByline(page("  Tom &amp; &#74;erry​ &lt;3 "))).toBe(
			"Tom & Jerry <3"
		);
	});

	test("a page with no byline or an empty name has no author", () => {
		expect(parseByline("<html><body>Not found</body></html>")).toBeNull();
		expect(parseByline(page("   "))).toBeNull();
	});

	test("a very long name is cut to the limit", () => {
		expect(parseByline(page("x".repeat(150)))?.length).toBe(AUTHOR_MAX);
	});
});

describe("fetchSteamAuthor", () => {
	const url =
		"https://steamcommunity.com/groups/titantf/announcements/detail/1";

	test("reads the page it is given as HTML", async () => {
		const asked: { accept: string; url: string }[] = [];
		const fetch: SteamFetch = (u, opts) => {
			asked.push({ accept: opts.accept, url: u });
			return Promise.resolve({
				body: Buffer.from(BYLINE),
				contentType: "text/html",
			});
		};
		expect(await fetchSteamAuthor(url, fetch)).toBe("myst");
		expect(asked).toEqual([{ accept: "text/html", url }]);
	});

	test("a page that cannot be read gives no author instead of failing", async () => {
		const fetch: SteamFetch = () => Promise.reject(new Error("offline"));
		expect(await fetchSteamAuthor(url, fetch)).toBeNull();
	});

	test("an aborted run still stops", async () => {
		const stop = new AbortController();
		stop.abort(new Error("stopped"));
		const fetch: SteamFetch = () => Promise.reject(new Error("aborted"));
		await expect(fetchSteamAuthor(url, fetch, stop.signal)).rejects.toThrow(
			"aborted"
		);
	});
});
