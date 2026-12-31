// A request that sends a file runs into the time limit while it is still
// sending: on a slow connection 20 s is not enough for 1.5 MB.
import { afterEach, expect, spyOn, test } from "bun:test";
import { MUTATION_TIMEOUT_MS } from "@hype/contracts/http-client";

import { api, UPLOAD_TIMEOUT_MS } from "@/lib/api-client";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

/** The time limits set while `send` runs. */
async function limitsOf(send: () => Promise<unknown>): Promise<unknown[]> {
	globalThis.fetch = (() =>
		Promise.resolve(Response.json({ ok: true }))) as unknown as typeof fetch;
	const timers = spyOn(globalThis, "setTimeout");
	try {
		await send();
		return timers.mock.calls.map(([, ms]) => ms);
	} finally {
		timers.mockRestore();
	}
}

test("a file has three minutes", async () => {
	const form = new FormData();
	form.set("picture", new File(["x"], "background.webp"));
	const limits = await limitsOf(() => api.put("/api/page-background", form));
	expect(limits).toContain(UPLOAD_TIMEOUT_MS);
	expect(limits).not.toContain(MUTATION_TIMEOUT_MS);
});

test("every other change keeps the short limit", async () => {
	const limits = await limitsOf(() =>
		api.put("/api/core/preferences", { theme: "dark" })
	);
	expect(limits).toContain(MUTATION_TIMEOUT_MS);
	expect(limits).not.toContain(UPLOAD_TIMEOUT_MS);
});
