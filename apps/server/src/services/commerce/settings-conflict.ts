// Two staff members on one settings form (#5850). The form sends all its
// settings, so the later save undid the earlier one. Now it also sends the
// settings it started from: only what differs from them is written, and a
// setting that somebody else changed meanwhile refuses the save.
import {
	changedMeanwhileText,
	sameValue,
	unseenOf,
} from "../../lib/unseen-changes";
import { CommerceError } from "./errors";

type Values = Record<string, unknown>;

const isGroup = (value: unknown): value is Values =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Every setting by its path ("rarities.Rare.stock"); a list is one setting. */
function byPath(group: object, prefix = ""): Values {
	const values: Values = {};
	for (const [key, value] of Object.entries(group)) {
		const path = `${prefix}${key}`;
		if (isGroup(value)) {
			Object.assign(values, byPath(value, `${path}.`));
		} else {
			values[path] = value;
		}
	}
	return values;
}

/** A copy of `group` with other `values`, by path. */
function withValues<T extends object>(
	group: T,
	values: Values,
	prefix = ""
): T {
	return Object.fromEntries(
		Object.entries(group).map(([key, value]) => {
			const path = `${prefix}${key}`;
			if (isGroup(value)) {
				return [key, withValues(value, values, `${path}.`)];
			}
			return [key, path in values ? values[path] : value];
		})
	) as T;
}

/** 409: `stored` is what the form then starts from. */
export const changedMeanwhile = (
	what: string,
	now: readonly string[],
	stored: object
) =>
	new CommerceError(409, "CHANGED_MEANWHILE", changedMeanwhileText(what, now), {
		details: { stored },
	});

/** What a settings contract says about a value (a zod schema fits). */
interface Contract {
	safeParse: (value: unknown) => {
		error?: { issues: readonly { message: string }[] };
		success: boolean;
	};
}

/**
 * The settings to store when a form that started from `seen` sends `sent`.
 * Without `seen` (an older page of the site) that is all of `sent`.
 */
export function mergeSettings<T extends object>({
	contract,
	nowText,
	seen,
	sent,
	stored,
}: {
	contract: Contract;
	/** What the refusal says of a setting: "Deals a day is now 10". */
	nowText: (path: string, value: unknown) => string;
	seen: T | undefined;
	sent: T;
	stored: T;
}): T {
	if (!seen) {
		return sent;
	}
	const [opened, held] = [byPath(seen), byPath(stored)];
	const changes = Object.entries(byPath(sent))
		.filter(
			([path, value]) =>
				!(sameValue(value, opened[path]) || sameValue(value, held[path]))
		)
		.map(([field, after]) => ({ after, before: held[field], field }));
	const unseen = unseenOf(changes, opened);
	if (unseen.length > 0) {
		throw changedMeanwhile(
			"These settings changed after you opened them",
			unseen.map(({ before, field }) => nowText(field, before)),
			stored
		);
	}
	const merged = withValues(
		stored,
		Object.fromEntries(changes.map(({ after, field }) => [field, after]))
	);
	// Each form was right on its own: a new minimum from one, a new maximum
	// from the other.
	const checked = contract.safeParse(merged);
	if (!checked.success) {
		throw changedMeanwhile(
			"These settings changed after you opened them and do not fit yours",
			checked.error?.issues.map(({ message }) => message) ?? [],
			stored
		);
	}
	return merged;
}
