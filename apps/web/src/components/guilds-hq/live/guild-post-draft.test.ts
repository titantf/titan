import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { readDraft } from "@/lib/form-draft";

import {
	fillGuildPost,
	type GuildPostDraft,
	keptGuildPost,
	NO_GUILD_POST,
} from "./guild-post-draft";

const WRITTEN: GuildPostDraft = {
	audience: "everyone",
	content: "Raid tonight at nine",
	settings: {
		allowReactions: true,
		approveReplies: true,
		replyAudience: "followers",
	},
};

describe("a guild post being written", () => {
	test("comes back after a refresh with who may read and answer it", () => {
		const raw = JSON.stringify(keptGuildPost(WRITTEN));
		expect(readDraft(raw, NO_GUILD_POST)).toEqual(WRITTEN);
	});

	test("an emptied box keeps nothing, so the next post is for the guild", () => {
		expect(keptGuildPost({ ...WRITTEN, content: "" })).toEqual(NO_GUILD_POST);
	});

	test("a public post leaves a box for the guild, with every choice reset", () => {
		const box = { ...WRITTEN };
		fillGuildPost(NO_GUILD_POST, {
			setAudience: (audience) => {
				box.audience = audience;
			},
			setContent: (content) => {
				box.content = content;
			},
			setSettings: (settings) => {
				box.settings = settings;
			},
		});
		expect(box).toEqual(NO_GUILD_POST);
	});

	test("the composer empties its box with the whole empty draft", () => {
		const source = readFileSync(
			join(import.meta.dir, "guild-composer.tsx"),
			"utf8"
		);
		const clear = source.slice(source.indexOf("const clear = "));
		expect(clear.slice(0, clear.indexOf("};"))).toContain(
			"fill(NO_GUILD_POST)"
		);
	});
});
