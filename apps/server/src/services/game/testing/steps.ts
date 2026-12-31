// The database steps a test makes (#4611), to show that a game report reads
// and saves together, and that a page asks for nothing twice (#3182).
// Test-only; never imported by the app.
import { mongoose } from "@hype/db";

const inTransaction = (args: readonly unknown[]): boolean =>
	args.some(
		(arg) =>
			typeof arg === "object" &&
			arg !== null &&
			"session" in arg &&
			Boolean(arg.session)
	);

async function record(
	run: () => Promise<unknown>,
	counts: (args: readonly unknown[]) => boolean
): Promise<string[]> {
	const steps: string[] = [];
	mongoose.set(
		"debug",
		(collection: string, method: string, ...args: unknown[]) => {
			if (counts(args)) {
				steps.push(`${collection}.${method}`);
			}
		}
	);
	try {
		await run();
	} finally {
		mongoose.set("debug", false);
	}
	return steps;
}

/** Runs `run` and returns its steps with a session, as `<collection>.<method>`. */
export const stepsDuring = (run: () => Promise<unknown>): Promise<string[]> =>
	record(run, inTransaction);

/** `stepsDuring` with the steps outside a transaction too. */
export const allStepsDuring = (
	run: () => Promise<unknown>
): Promise<string[]> => record(run, () => true);

/** How often one step was made. */
export const timesOf = (steps: readonly string[], step: string): number =>
	steps.filter((one) => one === step).length;
