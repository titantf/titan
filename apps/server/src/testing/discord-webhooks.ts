// Outbound Discord webhook posts captured from the global fetch, for the
// suites that check announcements, relays and staff alerts without calling
// Discord. Register it at the top level of a test file (it adds hooks).
import { afterAll, afterEach, beforeAll } from "bun:test";

export interface PostedWebhook {
	body: Record<string, unknown>;
	url: string;
}

/** The posts so far and the status the next posts are answered with. */
export interface WebhookCapture {
	posted: PostedWebhook[];
	status: number;
}

const DISCORD = "https://discord.com/";
const OK = 204;

/**
 * Replaces the global fetch for the file: Discord posts are recorded and
 * answered with `capture.status` (204 unless a test sets it), anything else
 * goes out. Posts and status are reset after each test and the real fetch is
 * restored after the file.
 */
export function captureDiscordWebhooks(): WebhookCapture {
	const capture: WebhookCapture = { posted: [], status: OK };
	const realFetch = globalThis.fetch;
	beforeAll(() => {
		globalThis.fetch = ((input: Request | string | URL, init?: RequestInit) => {
			const url = String(input instanceof Request ? input.url : input);
			if (url.startsWith(DISCORD)) {
				capture.posted.push({
					body: JSON.parse(String(init?.body ?? "{}")) as Record<
						string,
						unknown
					>,
					url,
				});
				return Promise.resolve(new Response(null, { status: capture.status }));
			}
			return realFetch(input, init);
		}) as typeof fetch;
	});
	afterEach(() => {
		capture.posted.length = 0;
		capture.status = OK;
	});
	afterAll(() => {
		globalThis.fetch = realFetch;
	});
	return capture;
}
