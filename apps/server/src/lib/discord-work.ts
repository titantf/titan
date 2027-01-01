// Posts to Discord that are under way, and emails on their way to the outbox
// (services/email/triggers.ts). Most of them wait for nobody: the
// request that made one has long answered. A shutdown waits for them here
// (`shutdown.ts`). A process that ended in the middle of a post left it
// marked as being sent, and such a post is never sent again: nobody knows
// whether Discord has it.
const underWay = new Set<Promise<unknown>>();

/** Remembers `work` until it is done; answers with the same promise. */
export function trackPost<T>(work: Promise<T>): Promise<T> {
	const forget = () => {
		underWay.delete(work);
	};
	underWay.add(work);
	work.then(forget, forget);
	return work;
}

/** Resolves when no post or email is under way. Never throws. */
export async function postsDone(): Promise<void> {
	while (underWay.size > 0) {
		// biome-ignore lint/performance/noAwaitInLoops: one that ends may have started another
		await Promise.allSettled(underWay);
	}
}
