/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

const COMPONENTS = new URL("../", import.meta.url);

/** The forum's replies: the same card around the forum's own editor. */
const OWN_EDITOR = ["forum/reply-composer.tsx"];

const read = (path: string) => readFileSync(new URL(path, COMPONENTS), "utf8");

const SHARED = new URL(
	"../../../../packages/site/src/components/social/",
	COMPONENTS
);
const shared = (path: string) => readFileSync(new URL(path, SHARED), "utf8");

test("a new post and an edited one share one composer (#1574)", () => {
	for (const path of ["composer.tsx", "edit-post-dialog.tsx"]) {
		expect(shared(path)).toContain("<ComposerCard");
		expect(shared(path)).not.toContain("<MarkdownEditor");
	}
	expect(read("social/post-detail.tsx")).not.toContain("<MarkdownEditor");
});

describe("comment boxes (#1365)", () => {
	test("no thread builds its own: they share CommentComposer", () => {
		const own = readdirSync(COMPONENTS, { recursive: true })
			.map((path) => String(path).replaceAll("\\", "/"))
			.filter((path) => path.endsWith(".tsx"))
			.filter((path) => read(path).includes("social/comment-box"));
		expect(own).toEqual(OWN_EDITOR);
	});

	test("trades, events, Workshop and profile walls use it", () => {
		for (const path of [
			"events/comments.tsx",
			"social/profile-wall.tsx",
			"tf2/outpost/trade-thread.tsx",
			"workshop/client.tsx",
		]) {
			expect(read(path)).toContain("<CommentComposer");
		}
	});

	test("a giveaway shows its feed post's thread", () => {
		expect(read("casino/giveaway-detail.tsx")).toContain("<Comments");
	});
});
