// Which Machine Attacks episodes are in play (#1482): those with a mission in
// ./missions.json, which `bun run game:missions` writes from the popfiles in
// game/. An episode taken out of play has its popfile set aside (ep7, #1453),
// so it drops out here with it, and is back in when the popfile is.
import type {
	LawFilter,
	MapRule,
	MvmChallengeMission,
} from "@hype/game-contract";

import { mapRuleMatches } from "../../game/challenges-contracts/game-fit";
import table from "./missions.json";

const EPISODE = "mvm_ma_ep";
const MAPS = Object.keys(table).filter((map) => map.startsWith(EPISODE));

const episodeRules = (filter: LawFilter): readonly MapRule[] => {
	const rules = filter.maps?.any ?? [];
	return rules.every((r) => r.pattern.toLowerCase().startsWith(EPISODE))
		? rules
		: [];
};

/** The rule counts on Machine Attacks maps only. */
export const isEpisodeRule = (filter: LawFilter): boolean =>
	episodeRules(filter).length > 0;

/** False when the rule needs a Machine Attacks episode that is out of play. */
export function episodeInPlay(filter: LawFilter): boolean {
	const rules = episodeRules(filter);
	return (
		rules.length === 0 ||
		MAPS.some((map) => rules.some((rule) => mapRuleMatches(rule, map, false)))
	);
}

/**
 * Whether an MvM challenge mission (Machine Attacks or 30 Waves) is in play:
 * the table has one of its maps, with the popfile it needs.
 */
export const missionInPlay = (
	mission: Pick<MvmChallengeMission, "maps" | "popfile">
): boolean =>
	Object.entries(table).some(
		([map, popfiles]) =>
			mission.maps.some((prefix) => map.startsWith(prefix)) &&
			popfiles.includes(mission.popfile ?? "")
	);
