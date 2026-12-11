// Command-line options of the check command and the steps they select.
import type { Profile, Step } from "./step";
import { PROFILES } from "./step";

export interface Options {
	bail: boolean;
	dryRun: boolean;
	list: boolean;
	only: string[];
	profile: Profile;
	report: boolean;
	skip: string[];
}

const LIST = (value: string) =>
	value
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);

export function parseArgs(argv: string[]): Options {
	const options: Options = {
		bail: false,
		dryRun: false,
		list: false,
		only: [],
		profile: "light",
		report: false,
		skip: [],
	};
	for (let i = 0; i < argv.length; i += 1) {
		const raw = argv[i] ?? "";
		const eq = raw.indexOf("=");
		const name = raw.startsWith("--") && eq !== -1 ? raw.slice(0, eq) : raw;
		const value = () => {
			if (eq !== -1 && raw.startsWith("--")) {
				return raw.slice(eq + 1);
			}
			i += 1;
			const next = argv[i];
			if (next === undefined) {
				throw new Error(`${name} needs a value`);
			}
			return next;
		};
		switch (name) {
			case "--bail":
				options.bail = true;
				break;
			case "--dry-run":
				options.dryRun = true;
				break;
			case "--list":
				options.list = true;
				break;
			case "--report":
				options.report = true;
				break;
			case "--only":
				options.only.push(...LIST(value()));
				break;
			case "--skip":
				options.skip.push(...LIST(value()));
				break;
			case "--profile": {
				const profile = value();
				if (!(PROFILES as readonly string[]).includes(profile)) {
					throw new Error(
						`unknown profile "${profile}" (${PROFILES.join(", ")})`
					);
				}
				options.profile = profile as Profile;
				break;
			}
			default:
				throw new Error(`unknown argument "${raw}"`);
		}
	}
	if (options.report && (options.only.length > 0 || options.skip.length > 0)) {
		throw new Error(
			"--report posts the status of a whole profile: drop --only / --skip"
		);
	}
	return options;
}

export function inProfile(step: Step, profile: Profile): boolean {
	return PROFILES.indexOf(step.tier) <= PROFILES.indexOf(profile);
}

/**
 * The steps of `profile`, narrowed by --only / --skip. A name that is not a
 * step at all is an error; --only may name a step of a bigger profile (it
 * runs that step on purpose).
 */
export function selectSteps(
	steps: Step[],
	profile: Profile,
	only: string[],
	skip: string[]
): Step[] {
	const names = new Set(steps.map((step) => step.name));
	const unknown = [...only, ...skip].filter((name) => !names.has(name));
	if (unknown.length > 0) {
		throw new Error(
			`unknown step ${unknown.map((n) => `"${n}"`).join(", ")} (--list shows them)`
		);
	}
	const skipped = new Set(skip);
	if (only.length > 0) {
		const wanted = new Set(only);
		return steps.filter(
			(step) => wanted.has(step.name) && !skipped.has(step.name)
		);
	}
	return steps.filter(
		(step) => inProfile(step, profile) && !skipped.has(step.name)
	);
}
