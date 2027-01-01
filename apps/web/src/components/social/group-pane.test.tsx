/// <reference types="bun" />
// The page /messages/guild stays open while the viewer changes guild (#6691):
// the address then answers with another chat. It is drawn under its own id,
// without the messages of the old guild, and what was typed for the old guild
// is sent with the old id, which the server refuses.
import { afterEach, describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { GroupPane } from "@/components/social/messages/groups/group-pane";
import {
	type ChatView,
	forgetChat,
	messagesKey,
	useSendGroupMessage,
} from "@/components/social/messages/groups/group-queries";
import {
	SAMPLE_CHAT,
	SAMPLE_GROUP_MESSAGES,
} from "@/components/social/messages/groups/group-samples";
import { groupTypingKey } from "@/lib/live/query-keys";

const OLD_ID = "65f0000000000000000000a1";
const NEW_ID = "65f0000000000000000000b2";

/** A page of a guild's chat with one message. */
const pageOf = (id: string, name: string, text: string): ChatView => ({
	chat: { ...SAMPLE_CHAT, id, name },
	emotes: {},
	items: SAMPLE_GROUP_MESSAGES.slice(0, 1).map((message) => ({
		...message,
		id: `${id}-message`,
		text,
	})),
	nextBefore: null,
	rank: "member",
	silenced: false,
	unread: 0,
});

const OLD = pageOf(OLD_ID, "Oldguild", "oldtalk");
const NEW = pageOf(NEW_ID, "Newguild", "newtalk");

/** The page that opened with the old guild, once `pages` were read again. */
function openWith(pages: ChatView[]) {
	const client = new QueryClient();
	client.setQueryData(messagesKey(OLD_ID), {
		pageParams: pages.map(() => undefined),
		pages,
	});
	const html = renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={client}>
				<GroupPane id={null} initial={OLD} />
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);
	return { client, html };
}

describe("the guild chat page after a change of guild", () => {
	test("shows the same guild as before without a change", () => {
		const { html } = openWith([OLD]);
		expect(html).toContain("Oldguild");
		expect(html).toContain("oldtalk");
	});

	test("opens the new guild's chat under its own id", () => {
		const { client, html } = openWith([NEW]);
		expect(html).toContain("Newguild");
		expect(html).toContain("newtalk");
		expect(client.getQueryData(messagesKey(NEW_ID))).toBeDefined();
	});

	test("never shows the messages of both guilds together", () => {
		const { html } = openWith([OLD, NEW]);
		expect(html).toContain("newtalk");
		expect(html).not.toContain("oldtalk");
		expect(html).not.toContain("Oldguild");
	});

	test("forgets what was read of the old chat, and only that", () => {
		const client = new QueryClient();
		for (const id of [OLD_ID, NEW_ID]) {
			client.setQueryData(messagesKey(id), { pageParams: [], pages: [] });
			client.setQueryData(groupTypingKey(id), { items: [] });
		}
		forgetChat(client, OLD_ID);
		expect(client.getQueryData(messagesKey(OLD_ID))).toBeUndefined();
		expect(client.getQueryData(groupTypingKey(OLD_ID))).toBeUndefined();
		expect(client.getQueryData(messagesKey(NEW_ID))).toBeDefined();
		expect(client.getQueryData(groupTypingKey(NEW_ID))).toBeDefined();
	});
});

describe("sending to the guild chat", () => {
	const realFetch = globalThis.fetch;

	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	test("says which chat the text was written for", async () => {
		const client = new QueryClient();
		const got: ReturnType<typeof useSendGroupMessage>[] = [];
		const Page = () => {
			got.push(useSendGroupMessage({ id: OLD_ID, ref: "guild" }));
			return null;
		};
		renderToStaticMarkup(
			<QueryClientProvider client={client}>
				<Page />
			</QueryClientProvider>
		);
		const sent: string[] = [];
		globalThis.fetch = ((path: string) => {
			sent.push(path);
			return Promise.resolve(Response.json({ ...OLD.items[0], emotes: {} }));
		}) as unknown as typeof fetch;
		await got[0]?.mutateAsync({
			key: crypto.randomUUID(),
			mentions: [],
			text: "our plan",
		});
		expect(sent).toEqual([
			`/api/social/group-chats/guild/messages?chatId=${OLD_ID}`,
		]);
	});
});
