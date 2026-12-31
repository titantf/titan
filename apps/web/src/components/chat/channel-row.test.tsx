/// <reference types="bun" />

// A server's row in the chat list (#2036): the map it plays, its flag, region
// and newest message.
import { describe, expect, test } from "bun:test";
import type { ChatChannel } from "@hype/contracts/chat";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { channelStub } from "@/components/chat/channel-identity";
import { ChannelRow } from "@/components/chat/channel-row";
import { channel } from "@/components/chat/chat-test-fixtures";
import { mapPictureUrl } from "@/components/servers/modes";
import { mapSources } from "@/lib/art-src";

const COVERS = new Map([
	["cp_dustbowl", "https://media.example/dustbowl.webp"],
	["pl_upward", "https://media.example/upward.webp"],
]);

/** The message line, cut at the edge of the row. */
const ONE_LINE = /class="[^"]*\btruncate\b[^"]*">Kiwi: x{120}</;

/** The newest message's time, with the full date as its hint. */
const TIME =
	/<time[^>]*dateTime="2026-12-25T10:00:00\.000Z"[^>]*title="Dec 25, 2026/;

const html = (
	row: ChatChannel,
	{ compact = false, emotes = {} as Record<string, string> } = {}
) => {
	const client = new QueryClient();
	client.setQueryData(["maps", "covers"], COVERS);
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<ChannelRow
				active={false}
				channel={row}
				compact={compact}
				emotes={emotes}
				onSelect={() => undefined}
			/>
		</QueryClientProvider>
	);
};

const text = (markup: string) => markup.replace(/<[^>]*>/g, "");

const last = (message: string, mine = false) => ({
	at: "2026-12-25T10:00:00.000Z",
	author: "Kiwi",
	message,
	mine,
});

describe("a server's row", () => {
	test("shows the picture of its map, which follows the map", () => {
		expect(html(channel())).toContain("upward.webp");
		const next = html(channel({ map: "cp_dustbowl" }));
		expect(next).toContain("dustbowl.webp");
		expect(next).not.toContain("upward.webp");
	});

	test("a map without a picture shows its mode's", () => {
		const { src } = mapSources(mapPictureUrl(new Map(), "koth_unheard_of"), 44);
		expect(html(channel({ map: "koth_unheard_of" }))).toContain(`src="${src}"`);
	});

	test("carries the flag, and names region and map", () => {
		const row = html(channel({ countryId: "HK" }));
		expect(row).toContain('data-flag="');
		expect(text(row)).toContain("Titan Payload, Hong Kong, map Upward");
	});

	test("the newest message, with who wrote it and its emotes", () => {
		expect(text(html(channel({ last: last("gg") })))).toContain("Kiwi: gg");
		expect(text(html(channel({ last: last("gg", true) })))).toContain(
			"You: gg"
		);
		const emotes = { kek: "https://media.example/kek.webp" };
		expect(html(channel({ last: last("nice :kek:") }), { emotes })).toContain(
			'src="https://media.example/kek.webp"'
		);
	});

	test("a long message stays on one line", () => {
		const row = html(channel({ last: last("x".repeat(120)) }));
		expect(row).toMatch(ONE_LINE);
	});

	test("no message yet says so", () => {
		expect(text(html(channel()))).toContain("No messages yet");
	});

	test("when it was sent, with the full date on hover, and the players", () => {
		const row = html(channel({ last: last("gg"), players: 5 }));
		expect(row).toMatch(TIME);
		expect(text(row)).toContain("Kiwi: gg, 5/24");
	});

	test("no message yet: the players, and no time", () => {
		const row = html(channel({ players: 5 }));
		expect(row).not.toContain("<time");
		expect(text(row)).toContain("No messages yet, 5/24");
	});

	test("offline: dimmed, with its flag and region, and no time", () => {
		const row = html(
			channel({ joinable: false, last: last("gg"), map: "", name: "" })
		);
		expect(row).not.toContain("<time");
		expect(row).toContain("opacity-60");
		expect(row).toContain("data-map-picture");
		expect(row).toContain('data-flag="');
		expect(text(row)).toContain("Unavailable, Singapore");
		expect(text(row)).toContain("Server is offline");
		expect(row).not.toContain("<button");
	});

	test("the picker's row is one line", () => {
		const row = text(
			html(channel({ last: last("gg"), players: 5 }), { compact: true })
		);
		expect(row).toContain("Singapore");
		expect(row).toContain("5/24");
		expect(row).not.toContain("gg");
		expect(row).not.toContain("ago");
	});
});

describe("Global's row", () => {
	test("keeps its globe and shows the newest message of all servers", () => {
		const row = html({ ...channelStub("global"), last: last("hello") });
		expect(row).not.toContain("data-map-picture");
		expect(row).not.toContain("data-flag");
		expect(text(row)).toContain("Kiwi: hello");
		expect(row).toMatch(TIME);
	});
});
