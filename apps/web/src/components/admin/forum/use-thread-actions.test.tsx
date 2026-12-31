/// <reference types="bun" />
// A switch on a thread shows on the tap and goes back when the server says
// no. Removing a thread is sent once however often it is tapped, and its row
// changes with the answer, not with the reload (#1533).
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";
import type { StaffThreadRow } from "@hype/contracts/staff-content";
import {
	QueryClient,
	QueryClientProvider,
	QueryObserver,
} from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { toast } from "@/lib/toast";

import { FORUM_KEY, FORUM_STAFF_API } from "./forum-shared";
import { useForumActions } from "./use-thread-actions";

interface Threads {
	items: StaffThreadRow[];
}

const LIST_KEY = [...FORUM_KEY, "threads", "all"];
const THREAD: StaffThreadRow = {
	archivedAt: null,
	author: {
		avatar: "",
		id: "65f000000000000000000002",
		name: "Scout",
		role: "user",
		steamId: "76561198000000001",
	},
	can: { remove: true, restore: false },
	categories: [],
	commentCount: 0,
	createdAt: "2026-01-01T00:00:00.000Z",
	href: "/forum/thread/65f000000000000000000001",
	id: "65f000000000000000000001",
	lastActivityAt: "2026-01-01T00:00:00.000Z",
	locked: false,
	pinned: false,
	removalReason: null,
	removedAt: null,
	removedBy: null,
	state: "visible",
	title: "Trading tips",
	viewCount: 5,
};
const REMOVED: StaffThreadRow = {
	...THREAD,
	can: { remove: false, restore: true },
	removalReason: "Spam",
	removedAt: "2026-01-02T00:00:00.000Z",
	state: "removedByStaff",
};

const realFetch = globalThis.fetch;
const failed = spyOn(toast, "error");

beforeEach(() => {
	failed.mockClear();
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

afterAll(() => {
	failed.mockRestore();
});

/** A console with one thread in its list, and what the hook gives a page. */
function openConsole() {
	const client = new QueryClient();
	client.setQueryData<Threads>(LIST_KEY, { items: [THREAD] });
	const got: ReturnType<typeof useForumActions>[] = [];
	const Page = () => {
		got.push(useForumActions());
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	return {
		actions: got[0] as ReturnType<typeof useForumActions>,
		client,
		rows: () => client.getQueryData<Threads>(LIST_KEY)?.items,
	};
}

/** Once every save has ended, its answer included. */
const saved = (client: QueryClient) =>
	new Promise<void>((resolve) => {
		const stop = client.getMutationCache().subscribe(() => {
			if (client.isMutating() === 0) {
				stop();
				resolve();
			}
		});
	});

describe("a switch on a thread", () => {
	test("shows before the server answers and goes back when it refuses", async () => {
		const { actions, client, rows } = openConsole();
		const whileSaving: unknown[] = [];
		globalThis.fetch = (() => {
			whileSaving.push(rows());
			return Promise.resolve(
				Response.json({ error: { code: "NO", message: "No" } }, { status: 409 })
			);
		}) as unknown as typeof fetch;
		actions.setFlag(THREAD.id, "pinned", true);
		await saved(client);
		expect(whileSaving).toEqual([[{ ...THREAD, pinned: true }]]);
		expect(rows()).toEqual([THREAD]);
		expect(failed).toHaveBeenCalledTimes(1);
		expect(failed).toHaveBeenCalledWith("Could not update the thread", {
			description: "No",
		});
	});
});

describe("removing a thread", () => {
	test("two quick taps send one request, and the row waits for no reload", async () => {
		const { actions, client, rows } = openConsole();
		const sent: string[] = [];
		const whileSaving: unknown[] = [];
		globalThis.fetch = ((path: string) => {
			sent.push(path);
			whileSaving.push(rows());
			return Promise.resolve(Response.json(REMOVED));
		}) as unknown as typeof fetch;
		let reloads = 0;
		const list = new QueryObserver<Threads>(client, {
			queryFn: () => {
				reloads += 1;
				return new Promise<Threads>(() => undefined);
			},
			queryKey: LIST_KEY,
			staleTime: Number.POSITIVE_INFINITY,
		});
		const leave = list.subscribe(() => undefined);
		const removal = {
			action: "remove",
			id: THREAD.id,
			reason: "Spam",
		} as const;
		const taps = [
			actions.moderateThread(removal),
			actions.moderateThread(removal),
		];
		await saved(client);
		await Promise.allSettled(taps);
		expect(sent).toEqual([`${FORUM_STAFF_API}/threads/${THREAD.id}/remove`]);
		// Not pretended: the row is as it was until the server has answered.
		expect(whileSaving).toEqual([[THREAD]]);
		expect(rows()).toEqual([REMOVED]);
		// The reload is on its way and never ends.
		expect(reloads).toBeGreaterThan(0);
		leave();
	});
});
