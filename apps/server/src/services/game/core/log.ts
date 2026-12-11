// Background logging of the game API (evlog). Request handlers pass the
// request's wide-event logger (`c.get("log")`); work outside a request (the
// rev watcher, defaults of the batch/snapshot/bootstrap services) uses this.
import { log } from "evlog";

/** Log a game API failure outside a request as an evlog error event. */
export function logGameError(message: string, error?: unknown): void {
	log.error({
		action: "game",
		error:
			error instanceof Error
				? { message: error.message, name: error.name, stack: error.stack }
				: error,
		message,
	});
}
