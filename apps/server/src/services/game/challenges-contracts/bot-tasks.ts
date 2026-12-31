// The rule and words of a challenge or a contract task as players get them:
// only real players count as enemies unless the task is about robots, and the
// text says so (@hype/contracts/law-bots, titantf/titan#1607). The game
// sections, the counters and the website read both through here, so they
// always agree.
import { botTask } from "@hype/contracts/law-bots";
import { contractWords } from "@hype/contracts/law-words";
import type { LawFilter } from "@hype/game-contract";

import { withShowHours } from "../../challenges/newyear-hours";
import { filterOf, filterOnce, type LawSource } from "./law";

/**
 * A challenge: the note goes in its name, or in its description when the name
 * does not say what to do. `max` is the longest name in bytes.
 */
export function challengeLaw(
	challenge: LawSource & { description?: string | null; name: string },
	module: string,
	max?: number
): { description: string; filter: LawFilter; name: string } {
	const name = contractWords(challenge.name);
	const description = withShowHours(
		contractWords(challenge.description ?? ""),
		module
	);
	const stored = filterOnce(challenge);
	const named = botTask({
		about: description,
		filter: stored,
		max,
		module,
		text: name,
	});
	if (named.text !== name) {
		return { description, filter: named.filter, name: named.text };
	}
	const told = botTask({
		about: name,
		filter: stored,
		module,
		text: description,
	});
	return { description: told.text, filter: named.filter, name };
}

/**
 * Half a goal line, stored with old challenges to be read after their name:
 * "on Christmas and winter maps". The rule names its maps and modes itself.
 */
const HALF_LINE = /^on\s/u;

/** A contract task: `text` is its goal line, "" when staff wrote none. */
export function taskLaw(
	task: { data?: unknown; description?: string | null; filter?: unknown },
	module: string
): { filter: LawFilter; text: string } {
	const data = (task.data ?? {}) as {
		gamemode?: string;
		map?: string;
		parameters?: string;
	};
	const told = botTask({
		filter: filterOf({ filter: task.filter, ...data }),
		module,
		text: task.description ?? "",
	});
	return HALF_LINE.test(told.text) ? { ...told, text: "" } : told;
}
