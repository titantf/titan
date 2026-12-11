// What the app sends and keeps: mutation requests and their Idempotency-Key,
// the online state, and the persisted offline cache.
import type { BrowserContext, Page, Request } from "@playwright/test";
import { expect } from "@playwright/test";

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
/** Persisted TanStack cache + its owner (lib/query-client.ts, lib/session-gate.ts). */
const CACHE_KEY = "hype.query-cache.v1";
const OWNER_KEY = "hype.cache.owner";

export function expectIdempotent(req: Request, what: string) {
	const key = req.headers()["idempotency-key"];
	expect(key, `${what}: Idempotency-Key header`).toMatch(UUID_RE);
	return key;
}

/** The key is a UUID (for keys collected from routed requests). */
export function expectUuid(key: string | undefined) {
	expect(key).toMatch(UUID_RE);
}

/** Runs `action` and returns the first `method` request to a URL matching `url`. */
export async function requestDuring(
	page: Page,
	method: string,
	url: RegExp,
	action: () => Promise<unknown>
): Promise<Request> {
	const [req] = await Promise.all([
		page.waitForRequest((r) => r.method() === method && url.test(r.url())),
		action(),
	]);
	return req;
}

/** Goes offline or back online, the way TanStack's onlineManager notices. */
export async function setOnline(
	context: BrowserContext,
	page: Page,
	on: boolean
) {
	await context.setOffline(!on);
	// TanStack's onlineManager listens to the window events.
	await page.evaluate(
		(online) => window.dispatchEvent(new Event(online ? "online" : "offline")),
		on
	);
}

/** The persisted query cache (JSON text, "" when absent) and its owner's user id. */
export const readStore = (page: Page) =>
	page.evaluate(
		([cacheKey, ownerKey]) => ({
			cache: localStorage.getItem(cacheKey) ?? "",
			owner: localStorage.getItem(ownerKey),
		}),
		[CACHE_KEY, OWNER_KEY]
	);
