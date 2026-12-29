// The database steps a test makes inside a transaction (#4611), to show that a
// game report reads and saves together. Test-only; never imported by the app.
import { mongoose } from "@hype/db";

const inTransaction = (args: readonly unknown[]): boolean =>
	args.some(
		(arg) =>
			typeof arg === "object" &&
			arg !== null &&
			"session" in arg &&
			Boolean(arg.session)
	);

/** Runs `run` and returns its steps with a session, as `<collection>.<method>`. */
export async function stepsDuring(
	run: () => Promise<unknown>
): Promise<string[]> {
	const steps: string[] = [];
	mongoose.set(
		"debug",
		(collection: string, method: string, ...args: unknown[]) => {
			if (inTransaction(args)) {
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

/** How often one step was made. */
export const timesOf = (steps: readonly string[], step: string): number =>
	steps.filter((one) => one === step).length;
