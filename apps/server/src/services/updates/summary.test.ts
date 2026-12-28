// One-line summaries of Markdown records, on the shapes hype's own posts use.
//   cd apps/server && bun test src/services/updates/summary.test.ts
import { describe, expect, test } from "bun:test";

import { markdownSummary, unslash } from "./summary";

describe("markdownSummary", () => {
	test("list items and short lines read as sentences", () => {
		expect(
			markdownSummary(
				"## Changes\n\n- Fixed 5 crashes on wave transitions\n- Updated translations\n- Scoreboard flickers on 4:3",
				"Patch"
			)
		).toBe(
			"Fixed 5 crashes on wave transitions. Updated translations. Scoreboard flickers on 4:3."
		);
		expect(
			markdownSummary(
				"Join us for the speedrun! Starts at 19:00 UTC\nVoice optional\n1. Prizes for the top 3",
				"Event"
			)
		).toBe(
			"Join us for the speedrun! Starts at 19:00 UTC. Voice optional. Prizes for the top 3."
		);
	});

	test("sentences that end already, links and emphasis stay as they are", () => {
		expect(
			markdownSummary("Read **all** about it in [the post](/blog/1).", "x")
		).toBe("Read all about it in the post.");
		expect(markdownSummary("Is it here? Yes!", "x")).toBe("Is it here? Yes!");
	});

	test("emote codes are left out, times and labels stay", () => {
		expect(markdownSummary(":success: To qualify, join us.", "x")).toBe(
			"To qualify, join us."
		);
		expect(markdownSummary("Note: starts at 10:30:00 today.", "x")).toBe(
			"Note: starts at 10:30:00 today."
		);
	});

	test("no prose: the fallback; long text is cut at a word", () => {
		expect(markdownSummary("# Only a heading", "Patch 4.2")).toBe("Patch 4.2");
		expect(markdownSummary(undefined, "Blog post")).toBe("Blog post");
		const long = markdownSummary("word ".repeat(100), "x");
		expect(long.length).toBeLessThanOrEqual(200);
		expect(long.endsWith("word…")).toBe(true);
	});
});

describe("unslash", () => {
	test("old event text loses its database escapes", () => {
		expect(unslash(String.raw`Founder\'s Birthday`)).toBe("Founder's Birthday");
		expect(
			markdownSummary(
				unslash(
					String.raw`Remembering our fallen soldier.\r\n\r\n(Image: Tergdon Guamji)`
				),
				"Event"
			)
		).toBe("Remembering our fallen soldier. (Image: Tergdon Guamji)");
	});

	test("clean text stays as it is", () => {
		expect(unslash("It's a new year.\nNew maps")).toBe(
			"It's a new year.\nNew maps"
		);
	});
});

describe("markdownSummary of old posts", () => {
	test("old site tags leave no markup and no lone full stops", () => {
		expect(
			markdownSummary(
				"[center]Type /pets in game to adopt her![/center]\n[center][/center]\n[center][color: orange]Server is pending migration[/color][/center]",
				"Blog"
			)
		).toBe("Type /pets in game to adopt her! Server is pending migration.");
	});

	test("an emptied heading and divider lines are not sentences", () => {
		expect(
			markdownSummary(
				'#### [center]Silvia the Seal is a pet now![/center]\n----\n[center]Type **/pets** in game.[/center]\n\n[center]![image description](https://titan.tf/seal.jpg "image title")[/center]',
				"Blog"
			)
		).toBe("Silvia the Seal is a pet now! Type /pets in game.");
	});
});
