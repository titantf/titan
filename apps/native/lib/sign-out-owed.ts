// Sign-outs the server does not know about yet. Signing out without a
// connection forgets the session on this phone only: on the server it stays
// live, so pushes for the old account keep coming here and the next account
// cannot register this phone (409 `PUSH_TOKEN_IN_USE`). The old session
// cookie is kept apart until the server has ended it.
// Platform-free (bun-tested): storage and requests are injected.
import { createSerialQueue } from "./serial";

/** Enough for a few accounts signed out one after another while offline. */
const MAX_OWED = 5;

interface OwedStorage {
	read: () => Promise<string | null>;
	write: (value: string) => Promise<unknown>;
}

const parseCookies = (raw: string | null): string[] => {
	try {
		const value: unknown = raw ? JSON.parse(raw) : [];
		return Array.isArray(value)
			? value.filter((entry): entry is string => typeof entry === "string")
			: [];
	} catch {
		return [];
	}
};

/** The list of session cookies that still have to be signed out. */
export function createOwedSignOuts(storage: OwedStorage) {
	const queue = createSerialQueue();
	const list = async () => parseCookies(await storage.read());
	const update = (change: (cookies: string[]) => string[]) =>
		queue(async () => {
			await storage.write(JSON.stringify(change(await list())));
		});
	let running: Promise<void> | null = null;
	const finishAll = async (send: (cookie: string) => Promise<boolean>) => {
		for (const cookie of await queue(list)) {
			// biome-ignore lint/performance/noAwaitInLoops: one sign-out after another
			if (await send(cookie).catch(() => false)) {
				await update((all) => all.filter((entry) => entry !== cookie));
			}
		}
	};
	return {
		add: (cookie: string) =>
			update((all) =>
				[...all.filter((entry) => entry !== cookie), cookie].slice(-MAX_OWED)
			),
		/**
		 * Send every owed sign-out; one that fails stays for the next time.
		 * `send` answers whether the server is done with it. Callers at the same
		 * moment share one run.
		 */
		finish: (send: (cookie: string) => Promise<boolean>): Promise<void> => {
			running ??= finishAll(send).finally(() => {
				running = null;
			});
			return running;
		},
		list: () => queue(list),
		remove: (cookie: string) =>
			update((all) => all.filter((entry) => entry !== cookie)),
	};
}

export type OwedSignOuts = ReturnType<typeof createOwedSignOuts>;

/**
 * The server is done with an owed sign-out: it answered, and trying again
 * would not change the answer. A 403 can come from a filter in front of the
 * server, with the session still live, so that one stays owed.
 */
export const signOutSettled = (status: number): boolean =>
	status < 500 && ![403, 408, 429].includes(status);

/**
 * End the session. `end` signs out with the server and forgets the session on
 * this phone first; it answers whether the server ended it. Without an answer
 * the phone is signed out all the same, and the server is told later. Throws
 * only when this phone is still signed in.
 */
export async function endSessionOrOwe(deps: {
	end: () => Promise<boolean>;
	owed: Pick<OwedSignOuts, "add" | "remove">;
	/** The stored session cookie ("" when signed out, and on web). */
	readCookie: () => Promise<string>;
}): Promise<void> {
	const cookie = await deps.readCookie();
	if (!cookie) {
		await deps.end();
		return;
	}
	await deps.owed.add(cookie).catch(() => undefined);
	try {
		if (await deps.end()) {
			await deps.owed.remove(cookie).catch(() => undefined);
		}
	} catch (error) {
		if (await deps.readCookie()) {
			await deps.owed.remove(cookie).catch(() => undefined);
			throw error;
		}
	}
}
