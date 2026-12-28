// The last work of the presence service's parts when it is told to stop
// (titantf/titan#3493).

/** The container has 10 seconds to stop. */
export const DRAIN_MS = 6000;

/** Runs every part's last work at once. False when some is left after `ms`. */
export async function drainAll(
	parts: readonly (() => Promise<unknown>)[],
	ms = DRAIN_MS
): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<boolean>((resolve) => {
		timer = setTimeout(() => resolve(false), ms);
	});
	const work = Promise.allSettled(parts.map((part) => part())).then(() => true);
	const done = await Promise.race([work, late]);
	clearTimeout(timer);
	return done;
}
