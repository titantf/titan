// Refunds and payouts go one row at a time, and one row that fails must not hold
// up everybody after it. `run` logs the failure with the ids of its row and lets
// the loop go on; `throwIfAny` after the loop still fails the job, so staff are
// told. A row that failed stays as it was, and the next run finds it again.
import { logEvent } from "./request-log";

export class Failures {
	readonly #errors: unknown[] = [];

	get count(): number {
		return this.#errors.length;
	}

	/** The result of `work`, or undefined when it failed. */
	async run<T>(
		fields: Record<string, unknown> & { action: string },
		work: () => Promise<T>
	): Promise<T | undefined> {
		try {
			return await work();
		} catch (error) {
			this.#errors.push(error);
			logEvent("warn", fields, error);
		}
	}

	/** `what`: "coinflips could not be cancelled". */
	throwIfAny(what: string): void {
		if (this.count > 0) {
			throw new AggregateError(this.#errors, `${this.count} ${what}`);
		}
	}
}
