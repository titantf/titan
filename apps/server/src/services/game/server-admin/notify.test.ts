// Staff posts on Discord: tried again when Discord did not take them, and
// never when they may be in the channel already.
import { expect, test } from "bun:test";

import type { WebhookAnswer } from "../../../lib/webhook";
import { sendAgain } from "./notify";

const answer = (
	status: number | null,
	retryAfterMs: number | null = null
): WebhookAnswer => ({
	ok: status !== null && status < 300,
	retryAfterMs,
	status,
});

/** Runs the tries after `first`; `next` are Discord's answers to them. */
async function tries(first: WebhookAnswer, ...next: WebhookAnswer[]) {
	const waits: number[] = [];
	let sent = 0;
	const ok = await sendAgain(
		first,
		() => {
			const now = next[sent] ?? answer(503);
			sent += 1;
			return Promise.resolve(now);
		},
		(ms) => {
			waits.push(ms);
			return Promise.resolve();
		}
	);
	return { ok, sent, waits };
}

test("a post Discord did not take is sent again until it does", async () => {
	expect(await tries(answer(503), answer(204))).toEqual({
		ok: true,
		sent: 1,
		waits: [2000],
	});
	expect(await tries(answer(429, 5000), answer(500), answer(204))).toEqual({
		ok: true,
		sent: 2,
		waits: [5000, 8000],
	});
	expect(await tries(answer(503))).toEqual({
		ok: false,
		sent: 2,
		waits: [2000, 8000],
	});
});

test("a post that may be there, or is refused, is not sent again", async () => {
	for (const first of [
		answer(null),
		answer(504),
		answer(404),
		answer(429, 3_600_000),
	]) {
		// biome-ignore lint/performance/noAwaitInLoops: one case at a time
		expect(await tries(first)).toEqual({ ok: false, sent: 0, waits: [] });
	}
	const unsure = await tries(answer(500), answer(null), answer(204));
	expect(unsure).toEqual({ ok: false, sent: 1, waits: [2000] });
});
