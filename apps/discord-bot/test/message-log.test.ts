// Long texts in the message log: once a message is gone from Discord, the log
// is the only place where staff can still read it.
import { describe, expect, test } from "bun:test";

import { createGuildFeatures } from "../src/guild-features";
import { starPost } from "../src/starboard";
import {
	BOT,
	CHAT,
	embedOf,
	fakeDiscord,
	flush,
	GUILD,
	MESSAGES,
	SECRET_TEXT,
	USER,
} from "./guild-fixtures";

const ID = "200000000000000001";
/** What Discord takes in one embed, all texts together. */
const EMBED_MAX = 6000;

interface Field {
	name: string;
	value: string;
}

function setup() {
	const discord = fakeDiscord();
	const features = createGuildFeatures(
		{
			guildId: GUILD,
			honeypot: null,
			members: null,
			messages: MESSAGES,
			moderation: null,
			starboard: null,
		},
		{ log: () => undefined, send: discord.send, token: "unused" }
	);
	features.onEvent("READY", { user: { id: BOT } });
	const event = (type: string, extra: object) =>
		features.onEvent(type, { channel_id: CHAT, guild_id: GUILD, ...extra });
	const write = (type: string, id: string, content: string, extra = {}) =>
		event(type, {
			author: { global_name: "Pyro Main", id: USER },
			content,
			id,
			type: 0,
			...extra,
		});
	const embeds = async () => {
		await flush();
		return discord.posts().map(embedOf);
	};
	return { embeds, event, write };
}

const valuesOf = (embed: Record<string, unknown> | undefined, name: string) =>
	((embed?.fields ?? []) as Field[])
		.filter((f) => f.name.startsWith(name))
		.map((f) => f.value);

describe("a long message", () => {
	test("that is deleted is logged to its last word", async () => {
		const { embeds, event, write } = setup();
		const content = `${"a".repeat(1023)}😀${"b".repeat(900)} ${SECRET_TEXT}`;
		write("MESSAGE_CREATE", ID, content);
		event("MESSAGE_DELETE", { id: ID });
		const [embed] = await embeds();
		const texts = valuesOf(embed, "Text");
		expect(texts.join("")).toBe(content);
		expect(texts.every((text) => text.length <= 1024)).toBe(true);
		// Not cut through the emoji.
		expect(texts[0]).toBe("a".repeat(1023));
	});

	test("edited down to a dot is logged as it was", async () => {
		const { embeds, write } = setup();
		const content = `${"a".repeat(1900)} ${SECRET_TEXT}`;
		write("MESSAGE_CREATE", ID, content);
		write("MESSAGE_UPDATE", ID, ".", { edited_timestamp: "x" });
		const [embed] = await embeds();
		expect(valuesOf(embed, "Before").join("")).toBe(content);
		expect(valuesOf(embed, "After")).toEqual(["."]);
	});

	test("replaced by another long one still fits in a post", async () => {
		const { embeds, write } = setup();
		write("MESSAGE_CREATE", ID, "a".repeat(4000));
		write("MESSAGE_UPDATE", ID, "b".repeat(4000), { edited_timestamp: "x" });
		const [embed] = await embeds();
		expect(valuesOf(embed, "After").join("")).toBe("b".repeat(4000));
		expect(valuesOf(embed, "Before").at(-1)).toEndWith("…");
		expect(JSON.stringify(embed).length).toBeLessThan(EMBED_MAX);
	});
});

describe("a picture", () => {
	const shot = { attachments: [{ filename: "shot_1.png" }] };

	test("that is deleted is named in the log, with or without a text", async () => {
		const { embeds, event, write } = setup();
		write("MESSAGE_CREATE", ID, "", shot);
		event("MESSAGE_DELETE", { id: ID });
		write("MESSAGE_CREATE", ID, "look", shot);
		event("MESSAGE_DELETE", { id: ID });
		const [bare, described] = await embeds();
		expect(valuesOf(bare, "Files")).toEqual(["`shot_1.png`"]);
		expect(valuesOf(described, "Text")).toEqual(["look"]);
		expect(valuesOf(described, "Files")).toEqual(["`shot_1.png`"]);
	});

	test("that goes in a bulk delete is named too", async () => {
		const { embeds, event, write } = setup();
		write("MESSAGE_CREATE", ID, "", shot);
		event("MESSAGE_DELETE_BULK", { ids: [ID] });
		const [embed] = await embeds();
		expect(String(embed?.description)).toEndWith(`<@${USER}>: \`shot_1.png\``);
	});
});

describe("a bulk delete", () => {
	const idOf = (n: number) => String(BigInt(ID) + BigInt(n));

	/** `texts` written and deleted together: the posts of the log. */
	function removed(texts: string[]) {
		const { embeds, event, write } = setup();
		for (const [n, text] of texts.entries()) {
			write("MESSAGE_CREATE", idOf(n), text);
		}
		event("MESSAGE_DELETE_BULK", { ids: texts.map((_, n) => idOf(n)) });
		return embeds();
	}

	test("of much text shows every message, over several posts", async () => {
		const texts = Array.from(
			{ length: 8 },
			(_, n) => `${"a".repeat(1500)} number ${n}`
		);
		const embeds = await removed(texts);
		const shown = embeds.map((e) => String(e.description));
		expect(shown.every((text) => text.length <= 4000)).toBe(true);
		const lines = shown.join("\n").split("\n");
		expect(lines.slice(1)).toEqual(texts.map((text) => `<@${USER}>: ${text}`));
		expect(embeds.map((e) => e.footer)).toEqual(
			embeds.map((_, i) => ({ text: `Part ${i + 1} of ${embeds.length}` }))
		);
	});

	test("of a flood stops after ten posts and says so", async () => {
		const embeds = await removed(
			Array.from({ length: 50 }, () => "a".repeat(1900))
		);
		expect(embeds).toHaveLength(10);
		expect(embeds.at(-1)?.footer).toEqual({
			text: "Part 10 of 25, the rest is not shown",
		});
	});
});

test("a starred text cut inside an emoji loses all of it", () => {
	const start = "a".repeat(3998);
	const { embeds } = starPost(GUILD, CHAT, ID, { content: `${start}😀bb` }, 3);
	expect(embeds[0]?.description).toBe(`${start}…`);
});
