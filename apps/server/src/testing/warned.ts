// The warnings a piece of work logs outside a request (lib/request-log.ts).
import { spyOn } from "bun:test";
import { log } from "evlog";

/** Runs `work`: its result, and the events with `action` it warned with. */
export async function warnedBy<T>(action: string, work: () => Promise<T>) {
	const warn = spyOn(log, "warn");
	try {
		const result = await work();
		const events = warn.mock.calls
			.map(([event]) => event as unknown as Record<string, unknown>)
			.filter((event) => event?.action === action);
		return { events, result };
	} finally {
		warn.mockRestore();
	}
}
