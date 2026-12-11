// Rich text: exact embed URLs for every allow-listed video host (Twitch's
// `parent` must be the public site host, not localhost), hostile ids → no
// embed, and @mentions of profiles with hostile display names.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

// The public host Twitch embeds must name; set before the env loads.
process.env.PUBLIC_SITE_URL = "https://titan.example";
const DB_URL = SERVER_TEST_DB_URL;

const { mongoose, ProfileModel } = await import("@hype/db");
const { renderRichText, videoEmbedUrl } = await import("./format");
const { SITE_ORIGIN } = await import("../../lib/site");
// `bun test --isolate` (the package script) loads the env above; in a shared
// process another file may have loaded it first.
const PARENT = new URL(SITE_ORIGIN).hostname;
const { buildRenderContext, renderForumMarkdown } = await import(
	"../forum/format"
);

const LINK_RE = /<a [^>]*href="(?<href>[^"]*)"/gu;
const SCRIPT_URL_RE = /(?:href|src)="\s*javascript:/iu;
const IMG_ONERROR_RE = /<img[^>]*onerror/iu;
const EVENT_ATTR_RE = /<[a-z]+[^>]*\son[a-z]+=/iu;

const HOSTILE_NAME =
	"x](javascript:alert(1)) <img src=x onerror=alert(1)> `tick` [y]";
let evil: { steamId: string };

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await ProfileModel.init();
	evil = { steamId: "76561198600000001" };
	await ProfileModel.create({
		legacyId: 4242,
		name: HOSTILE_NAME,
		steamId: evil.steamId,
		userId: new mongoose.Types.ObjectId(),
		username: "evil",
	});
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("videoEmbedUrl", () => {
	test.each([
		[
			"https://www.twitch.tv/somebody/clip/FunnyClip-AbC_12",
			`https://clips.twitch.tv/embed?clip=FunnyClip-AbC_12&parent=${PARENT}`,
		],
		[
			"https://www.twitch.tv/videos/123456789",
			`https://player.twitch.tv/?video=123456789&parent=${PARENT}&autoplay=false`,
		],
		[
			"https://twitch.tv/somechannel",
			`https://player.twitch.tv/?channel=somechannel&parent=${PARENT}&autoplay=false`,
		],
		["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871"],
		[
			"https://dai.ly/x8abc12",
			"https://www.dailymotion.com/embed/video/x8abc12",
		],
		[
			"https://www.dailymotion.com/video/x8abc12",
			"https://www.dailymotion.com/embed/video/x8abc12",
		],
		[
			"www.youtube.com/watch?v=dQw4w9WgXcQ",
			"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
		],
	])("%s → %s", (input, expected) => {
		expect(videoEmbedUrl(input)).toBe(expected);
	});

	test.each([
		"https://vimeo.com/not-a-number",
		"https://twitch.tv/some%22channel",
		"https://twitch.tv/a/b/c",
		"https://www.youtube.com/watch?v=%22onload%3D",
		"https://dai.ly/",
		"https://evil.example/twitch.tv/x",
		"javascript:alert(1)",
		"ftp://vimeo.com/123",
		"not a url",
	])("hostile or unknown %s → null", (input) => {
		expect(videoEmbedUrl(input)).toBeNull();
	});

	test("the Twitch parent is never localhost when a public host is configured", () => {
		const url = new URL(
			videoEmbedUrl("https://twitch.tv/somechannel") as string
		);
		expect(url.searchParams.get("parent")).toBe(PARENT);
		if (SITE_ORIGIN === "https://titan.example") {
			expect(PARENT).toBe("titan.example");
		}
		expect(PARENT).not.toBe("");
	});
});

describe("@mentions with a hostile display name", () => {
	test("site rich text: one /u/<steamId> link, no script vector", async () => {
		const html = await renderRichText("hello @evil and @4242!");
		const links = [...html.matchAll(LINK_RE)].map((m) => m[1]);
		expect(links).toEqual([`/u/${evil.steamId}`, `/u/${evil.steamId}`]);
		// The hostile name is link text only (escaped), never markup or a URL.
		expect(html).not.toMatch(SCRIPT_URL_RE);
		expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
		expect(html).not.toMatch(IMG_ONERROR_RE);
		expect(html).not.toMatch(EVENT_ATTR_RE);
	});

	test("forum markdown: one profile link, no script vector", async () => {
		const md = "hi @evil [video]https://vimeo.com/76979871[/video]";
		const html = renderForumMarkdown(md, await buildRenderContext([md]));
		const links = [...html.matchAll(LINK_RE)].map((m) => m[1]);
		expect(links).toContain(`/profiles/${evil.steamId}`);
		expect(html).not.toMatch(SCRIPT_URL_RE);
		expect(html).not.toMatch(EVENT_ATTR_RE);
		// The forum only embeds YouTube; other hosts stay a plain link.
		expect(html).not.toContain("<iframe");
		expect(links).toContain("https://vimeo.com/76979871");
	});

	test("forum [video]url[/video] (no spaces) embeds YouTube instead of autolinking the closing tag", () => {
		const html = renderForumMarkdown(
			"look [video]https://youtu.be/dQw4w9WgXcQ[/video] here"
		);
		expect(html).toContain(
			'<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"'
		);
		expect(html).not.toContain("%5B/video%5D");
		expect(html).not.toContain("[/video]");
	});
});
