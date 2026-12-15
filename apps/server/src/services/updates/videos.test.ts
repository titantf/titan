// Whether each video of an update may be embedded (oEmbed answers), and old
// rows that stored bare URLs.
//   cd apps/server && bun test src/services/updates/videos.test.ts
import { describe, expect, test } from "bun:test";

import { FeedFetchError } from "../social/news/errors";
import type { SteamFetch } from "./steam-client";
import { checkVideos, oembedCheckUrl, storedVideos } from "./videos";

const yt = (id: string) => `https://www.youtube-nocookie.com/embed/${id}`;
const ytCheck = (id: string) =>
	`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
const TWITCH =
	"https://player.twitch.tv/?video=123&parent=titan.tf&autoplay=false";

const refused = (status: number) =>
	new FeedFetchError("HTTP_ERROR", `The source answered ${status}.`, {
		sourceStatus: status,
	});

/** oEmbed as recorded on 9 Dec 2026: the Tour of Destruction Trailer's two
 * videos (ZqxfpIGnOIw refuses embedding, wkQYqu_aidY allows it). */
function recorded(answers: Record<string, number | "offline">) {
	const asked: string[] = [];
	const fetch: SteamFetch = (url) => {
		asked.push(url);
		const answer = Object.entries(answers).find(([id]) =>
			url.includes(encodeURIComponent(id))
		)?.[1];
		if (answer === undefined) {
			return Promise.reject(new Error(`no recorded answer for ${url}`));
		}
		if (answer === "offline") {
			return Promise.reject(
				new FeedFetchError("UNREACHABLE", "The source cannot be reached.")
			);
		}
		if (answer !== 200) {
			return Promise.reject(refused(answer));
		}
		return Promise.resolve({
			body: Buffer.from("{}"),
			contentType: "application/json",
		});
	};
	return { asked, fetch };
}

describe("oembedCheckUrl", () => {
	test("YouTube (both hosts) and Vimeo have a check, other hosts none", () => {
		expect(oembedCheckUrl(yt("wkQYqu_aidY"))).toBe(ytCheck("wkQYqu_aidY"));
		expect(oembedCheckUrl("https://www.youtube.com/embed/wkQYqu_aidY")).toBe(
			ytCheck("wkQYqu_aidY")
		);
		expect(oembedCheckUrl("https://player.vimeo.com/video/76979871")).toBe(
			`https://vimeo.com/api/oembed.json?url=${encodeURIComponent("https://vimeo.com/76979871")}`
		);
		expect(oembedCheckUrl(TWITCH)).toBeNull();
		expect(oembedCheckUrl(`${yt("abc")}?autoplay=1`)).toBeNull();
	});
});

describe("checkVideos", () => {
	test("a refused video is not embeddable, an allowed one is", async () => {
		const { asked, fetch } = recorded({ wkQYqu_aidY: 200, ZqxfpIGnOIw: 401 });
		const videos = await checkVideos(
			[yt("ZqxfpIGnOIw"), yt("wkQYqu_aidY"), yt("ZqxfpIGnOIw")],
			fetch,
			new Map()
		);
		expect(videos).toEqual([
			{ canEmbed: false, url: yt("ZqxfpIGnOIw") },
			{ canEmbed: true, url: yt("wkQYqu_aidY") },
			{ canEmbed: false, url: yt("ZqxfpIGnOIw") },
		]);
		// A video that appears twice is asked once.
		expect(asked).toEqual([ytCheck("ZqxfpIGnOIw"), ytCheck("wkQYqu_aidY")]);
	});

	test("403 and 404 (private or gone) are not embeddable either", async () => {
		const { fetch } = recorded({ gone1: 404, priv1: 403 });
		const videos = await checkVideos(
			[yt("priv1"), yt("gone1")],
			fetch,
			new Map()
		);
		expect(videos.map((v) => v.canEmbed)).toEqual([false, false]);
	});

	test("a host that cannot be asked keeps the last answer, else embeds", async () => {
		const { fetch } = recorded({ known1: "offline", new1: "offline" });
		const videos = await checkVideos(
			[yt("known1"), yt("new1")],
			fetch,
			new Map([[yt("known1"), false]])
		);
		expect(videos.map((v) => v.canEmbed)).toEqual([false, true]);
	});

	test("hosts without a check are embedded without a request", async () => {
		const { asked, fetch } = recorded({});
		expect(await checkVideos([TWITCH], fetch, new Map())).toEqual([
			{ canEmbed: true, url: TWITCH },
		]);
		expect(asked).toEqual([]);
	});
});

describe("storedVideos", () => {
	test("bare URLs of older rows read as embeddable videos", () => {
		expect(
			storedVideos([
				yt("a"),
				{ canEmbed: false, url: yt("b") },
				{ url: yt("c") },
				null,
				{ canEmbed: true },
			])
		).toEqual([
			{ canEmbed: true, url: yt("a") },
			{ canEmbed: false, url: yt("b") },
			{ canEmbed: true, url: yt("c") },
		]);
		expect(storedVideos(undefined)).toEqual([]);
	});
});
