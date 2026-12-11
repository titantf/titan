// Exponential backoff with jitter (Steam outages, backend hiccups, rate limits).

export interface BackoffOptions {
	baseMs: number;
	maxMs: number;
}

/** "Equal jitter": half the exponential delay fixed, half random — never 0, never a thundering herd. */
export function backoffDelay(
	attempt: number,
	{ baseMs, maxMs }: BackoffOptions,
	random: () => number = Math.random
): number {
	const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
	return Math.round(exp / 2 + random() * (exp / 2));
}

export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
	new Promise((resolve) => {
		if (signal?.aborted) {
			resolve();
			return;
		}
		const timer = setTimeout(resolve, ms);
		signal?.addEventListener(
			"abort",
			() => {
				clearTimeout(timer);
				resolve();
			},
			{ once: true }
		);
	});

export interface RetryOptions extends BackoffOptions {
	/** Total attempts including the first. */
	attempts: number;
	onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
	shouldRetry?: (error: unknown) => boolean;
	signal?: AbortSignal;
	sleep?: (ms: number) => Promise<void>;
}

export async function retry<T>(
	fn: (attempt: number) => Promise<T>,
	options: RetryOptions
): Promise<T> {
	const wait = options.sleep ?? ((ms: number) => sleep(ms, options.signal));
	for (let attempt = 0; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: sequential retries by design
			return await fn(attempt);
		} catch (error) {
			const last = attempt + 1 >= options.attempts;
			if (
				last ||
				options.signal?.aborted ||
				(options.shouldRetry && !options.shouldRetry(error))
			) {
				throw error;
			}
			const delay = backoffDelay(attempt, options);
			options.onRetry?.(error, attempt + 1, delay);
			await wait(delay);
		}
	}
}
