// The rules a campaign step is played under (titan#1329): the classes, maps,
// game modes and time limit of its Titan Law filter, for the chips under its
// task on the Campaign tab. Everything else stays in the step's own words.
import type { HubStepRules } from "@hype/contracts/challenges";
import { isUnreadableFilter } from "@hype/game-contract";

import { filterOf, type LawSource } from "../game/challenges-contracts/law";

/** The step's rules, or undefined when it has none to show. */
export function stepRules(source: LawSource): HubStepRules | undefined {
	const filter = filterOf(source);
	// A rule that can't be read counts nothing: no chips that would say where.
	if (isUnreadableFilter(filter)) {
		return undefined;
	}
	const fromStart = (filter.startTimer?.seconds ?? 0) > 0;
	const seconds =
		(fromStart ? filter.startTimer?.seconds : filter.timer?.seconds) ??
		filter.maxDuration ??
		0;
	const rules: HubStepRules = {
		classes: [...(filter.self?.classes ?? [])],
		maps: (filter.maps?.any ?? []).map((m) =>
			m.wave === undefined
				? { match: m.match, pattern: m.pattern }
				: { match: m.match, pattern: m.pattern, wave: m.wave }
		),
		modes: [...(filter.gamemodes?.any ?? [])],
		timeLimit: seconds > 0 ? { fromStart, seconds } : null,
	};
	const shown =
		rules.classes.length + rules.maps.length + rules.modes.length > 0 ||
		rules.timeLimit !== null;
	return shown ? rules : undefined;
}
