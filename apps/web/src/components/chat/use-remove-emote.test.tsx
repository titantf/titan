/// <reference types="bun" />
// Deleting an emote reads the lists again, also when the server says no: it
// may be gone already, deleted in another tab or turned down by staff.
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { EMOTES_QUERY_KEY } from "@/components/chat/emote-picker";
import { useRemoveEmote } from "@/components/chat/use-remove-emote";
import { toast } from "@/lib/toast";

const ID = "65f000000000000000000001";

const realFetch = globalThis.fetch;
const failed = spyOn(toast, "error").mockReturnValue("failed");
const done = spyOn(toast, "success").mockReturnValue("done");

beforeEach(() => {
	failed.mockClear();
	done.mockClear();
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

afterAll(() => {
	failed.mockRestore();
	done.mockRestore();
});

/** Deletes one emote while the server gives `answer`. */
async function remove(answer: () => Promise<Response>) {
	globalThis.fetch = answer as unknown as typeof fetch;
	const client = new QueryClient();
	client.setQueryData(EMOTES_QUERY_KEY, { items: [], quota: null });
	const got: ReturnType<typeof useRemoveEmote>[] = [];
	const Page = () => {
		got.push(useRemoveEmote());
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	await got[0]?.mutateAsync(ID).catch(() => undefined);
	return client.getQueryState(EMOTES_QUERY_KEY)?.isInvalidated;
}

const refuse = (code: string, message: string, status: number) => () =>
	Promise.resolve(Response.json({ error: { code, message } }, { status }));

test("a deleted emote leaves the lists", async () => {
	const stale = await remove(() =>
		Promise.resolve(Response.json({ deleted: true }))
	);
	expect(stale).toBe(true);
	expect(done).toHaveBeenCalledWith("Emote deleted.");
});

test("an emote that is gone already leaves the lists too", async () => {
	const stale = await remove(refuse("NOT_FOUND", "Emote not found.", 404));
	expect(stale).toBe(true);
	expect(failed).toHaveBeenCalledWith("Emote not found.");
	expect(done).not.toHaveBeenCalled();
});

test("after the hour the lists are read again, with the reason", async () => {
	const stale = await remove(refuse("DELETE_WINDOW_EXPIRED", "Too late.", 403));
	expect(stale).toBe(true);
	expect(failed).toHaveBeenCalledWith(
		"Emotes can no longer be deleted 1 hour after creation."
	);
});
