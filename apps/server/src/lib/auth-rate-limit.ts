/**
 * Better Auth's rate limits on the API's fixed window. Better Auth's own
 * database storage moves the window along with every request it lets through:
 * "20 a minute" then means 20 until a whole minute passes without one, which
 * never comes on an address many players share (a school, a mobile network, the
 * server of a site with Login with Titan). Here the window starts with its
 * first request and ends on time. The numbers stay Better Auth's
 * (packages/auth `rateLimit` and its plugins).
 */
import { hitMongo } from "./rate-limit";

export const authRateLimitStorage = {
	async consume(
		key: string,
		rule: { max: number; window: number }
	): Promise<{ allowed: boolean; retryAfter: number | null }> {
		const { count, resetAt } = await hitMongo(
			`auth:${key}`,
			rule.window * 1000
		);
		if (count <= rule.max) {
			return { allowed: true, retryAfter: null };
		}
		return {
			allowed: false,
			retryAfter: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
		};
	},
};

/**
 * `response`, with the wait of a refusal in `Retry-After` too: Better Auth
 * sends only `X-Retry-After`, which no client of ours reads.
 */
export function withRetryAfter(response: Response): Response {
	const wait = response.headers.get("x-retry-after");
	if (response.status !== 429 || !wait || response.headers.has("retry-after")) {
		return response;
	}
	const headers = new Headers(response.headers);
	headers.set("retry-after", wait);
	return new Response(response.body, {
		headers,
		status: response.status,
		statusText: response.statusText,
	});
}
