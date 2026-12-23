/** Flags of the release scripts' command lines: `--name value`. */

/** A flag's value; undefined when the flag is absent, an error when its value is. */
export function optionalArg(args: string[], name: string): string | undefined {
	const index = args.indexOf(`--${name}`);
	if (index === -1) {
		return undefined;
	}
	const value = args[index + 1];
	if (value === undefined) {
		throw new Error(`missing value for --${name}`);
	}
	return value;
}

export function arg(args: string[], name: string, fallback?: string): string {
	const value = optionalArg(args, name) ?? fallback;
	if (value === undefined) {
		throw new Error(`missing --${name}`);
	}
	return value;
}
