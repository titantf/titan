// Legacy feed text: raw imported posts (real samples from titan.tf, as stored
// in social_posts) come out clean; new posts and fixed posts never change.
import { describe, expect, test } from "bun:test";
import {
	cleanLegacyText,
	fixLegacyText,
	hasRawLegacyText,
	legacyAwareText,
	maskSpoilers,
} from "./legacy-content";
import { unescapeLegacy, unescapeLegacyQuotes } from "./legacy-text";

/** Raw `message` values of imported posts, byte for byte as stored. */
const RAW = {
	claim:
		"### S&Box Key\\n2EC4B99C-6A0D-40C9-AF82-DAF3FAF9F44F\\n\\n##### Claim it fast!\\nhttps://asset.party/~invitecode",
	image:
		'![image description](https://media.titan.tf/legacy/discord/774245036170412074-1078879635665850398-image.png \\"image title\\")',
	lie: 'The most often said lie\\n\\n# [spoiler]\\"I\\\'m okay.\\"[/spoiler]\\n\\n[spoiler]The most often said lie is, \\"I\\\'m okay.\\"[/spoiler]',
	servers:
		"Servers are down due to SourceMod\\n\\nWe\\'ll update again.\\n\\nYou can keep track here:\\n[GitHub Issue](https://github.com/alliedmodders/sourcemod/issues/2264)",
	spoilerKey:
		"S&Box Key!\\n\\n[spoiler]4EBBEB8A-075E-4D5A-8D6E-87237AF4AF62[/spoiler]",
	tenK: "# 10k players!",
	video:
		"#### It ain\\'t big enough...\\n\\n[video=youtube]https://www.youtube.com/watch?v=pamgs-9cxQ0[/video]",
	windows: "Path: C:\\\\new\\\\folder",
} as const;

describe("unescapeLegacy", () => {
	test("undoes PHP slash escapes and normalises line breaks", () => {
		expect(unescapeLegacy('There isn\\\'t enough\r\n## \\"Boom\\"')).toBe(
			'There isn\'t enough\n## "Boom"'
		);
		expect(unescapeLegacy("a\\r\\nb\\nc\r\nd\\re\\\\f")).toBe("a\nb\nc\nde\\f");
		expect(unescapeLegacy(42)).toBe(42);
	});
});

describe("unescapeLegacyQuotes", () => {
	test("frees the quotes and leaves paths, line breaks and new text", () => {
		expect(unescapeLegacyQuotes('He didn\\\'t say \\"sorry\\"')).toBe(
			'He didn\'t say "sorry"'
		);
		for (const kept of ["C:\\new\\readme.txt", "one\\ntwo", "a\nb", "didn't"]) {
			expect(unescapeLegacyQuotes(kept)).toBe(kept);
		}
	});
});

describe("fixLegacyText (real titan.tf posts)", () => {
	test("escaped line breaks become real ones, headings get their own line", () => {
		expect(fixLegacyText(RAW.claim)).toBe(
			"### S&Box Key\n2EC4B99C-6A0D-40C9-AF82-DAF3FAF9F44F\n\n##### Claim it fast!\nhttps://asset.party/~invitecode"
		);
		expect(fixLegacyText(RAW.servers)).toBe(
			"Servers are down due to SourceMod\n\nWe'll update again.\n\nYou can keep track here:\n[GitHub Issue](https://github.com/alliedmodders/sourcemod/issues/2264)"
		);
	});

	test("escaped quotes are restored, so an image title parses again", () => {
		expect(fixLegacyText(RAW.image)).toBe(
			'![image description](https://media.titan.tf/legacy/discord/774245036170412074-1078879635665850398-image.png "image title")'
		);
		expect(fixLegacyText(RAW.lie)).toBe(
			'The most often said lie\n\n# [spoiler]"I\'m okay."[/spoiler]\n\n[spoiler]The most often said lie is, "I\'m okay."[/spoiler]'
		);
	});

	test("keeps the supported tags, drops the [video=host] hint", () => {
		expect(fixLegacyText(RAW.spoilerKey)).toBe(
			"S&Box Key!\n\n[spoiler]4EBBEB8A-075E-4D5A-8D6E-87237AF4AF62[/spoiler]"
		);
		expect(fixLegacyText(RAW.video)).toBe(
			"#### It ain't big enough...\n\n[video]https://www.youtube.com/watch?v=pamgs-9cxQ0[/video]"
		);
	});

	test("an escaped backslash stays one backslash; plain text is untouched", () => {
		expect(fixLegacyText(RAW.windows)).toBe("Path: C:\\new\\folder");
		expect(fixLegacyText(RAW.tenK)).toBe("# 10k players!");
	});
});

describe("legacyAwareText", () => {
	test("a moved legacy comment or guestbook entry reads like it did", () => {
		const before = legacyAwareText({ legacyId: 12, message: RAW.servers });
		for (const id of [{ legacyCommentId: 12 }, { legacyWallId: 12 }]) {
			expect(legacyAwareText({ ...id, message: RAW.servers })).toBe(before);
		}
	});

	test("raw imported text is fixed on the fly", () => {
		const doc = { legacyId: 5170, message: RAW.servers };
		expect(hasRawLegacyText(doc)).toBe(true);
		expect(legacyAwareText(doc)).toBe(fixLegacyText(RAW.servers));
	});

	test("fixed imported text is never unescaped twice", () => {
		const fixed = fixLegacyText(RAW.windows);
		const doc = {
			legacyId: 5171,
			legacyTextFixedAt: new Date(),
			message: fixed,
		};
		expect(hasRawLegacyText(doc)).toBe(false);
		expect(legacyAwareText(doc)).toBe("Path: C:\\new\\folder");
	});

	test("new posts come out exactly as written", () => {
		const samples = [
			"Line one\nLine two\n\n## Heading\n- item\n\n`code \\n stays`",
			"Literal backslash-n typed by a player: \\n and \\'quotes\\'",
			"[spoiler]not a tag in new posts[/spoiler] **bold** _em_",
			"# Big news",
			"",
		];
		for (const message of samples) {
			expect(legacyAwareText({ message })).toBe(message);
			expect(hasRawLegacyText({ message })).toBe(false);
		}
		expect(legacyAwareText({})).toBe("");
	});
});

describe("cleanLegacyText (escapes left after the one unescape)", () => {
	test("text line breaks and quotes become the real characters", () => {
		expect(cleanLegacyText("GG everyone!\\nSee you\\r\\nnext wipe")).toBe(
			"GG everyone!\nSee you\nnext wipe"
		);
		expect(cleanLegacyText("He said \\\"gg ez\\\" and \\'left\\'")).toBe(
			"He said \"gg ez\" and 'left'"
		);
	});

	test("HTML entities are decoded once", () => {
		expect(
			cleanLegacyText("&quot;Strange&quot; don&#039;t &gt;:( &amp;lt;b&amp;gt;")
		).toBe('"Strange" don\'t >:( &lt;b&gt;');
	});

	test("code and Windows paths keep their backslashes", () => {
		expect(cleanLegacyText("Path: C:\\new\\folder")).toBe(
			"Path: C:\\new\\folder"
		);
		expect(cleanLegacyText("use `a\\nb` here\\nok")).toBe(
			"use `a\\nb` here\nok"
		);
	});

	test("legacy rows are cleaned, new posts are not", () => {
		const raw = 'line\\\\nnext \\\\\\"quoted\\\\\\" &quot;x&quot;';
		expect(legacyAwareText({ legacyId: 7, message: raw })).toBe(
			'line\nnext "quoted" "x"'
		);
		expect(legacyAwareText({ message: raw })).toBe(raw);
	});
});

describe("maskSpoilers", () => {
	test("hides every spoiler, keeps the rest", () => {
		expect(maskSpoilers(fixLegacyText(RAW.spoilerKey))).toBe(
			"S&Box Key!\n\n(spoiler)"
		);
		expect(maskSpoilers("a [SPOILER]x[/spoiler] b [spoiler]y[/spoiler]")).toBe(
			"a (spoiler) b (spoiler)"
		);
	});
});
