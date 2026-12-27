// Every team contract a server can start (#1251), by difficulty with what it
// pays. Read from the same table the servers and the game pay by
// (`TEAM_CONTRACT_REWARDS`), so the page never quotes other numbers.
import { TEAM_CONTRACT_NAMES } from "@hype/contracts/team-contracts";
import {
	TEAM_CONTRACT_DIFFICULTIES,
	TEAM_CONTRACT_DIFFICULTY,
	TEAM_CONTRACT_ENTRIES,
	TEAM_CONTRACT_REWARDS,
} from "@hype/game-contract";

import { DIFFICULTY_NAMES, TeamRewards } from "./team-contracts-board";

const GROUPS = TEAM_CONTRACT_DIFFICULTIES.map((difficulty) => {
	const entries = TEAM_CONTRACT_ENTRIES.filter(
		(entry) => TEAM_CONTRACT_DIFFICULTY[entry] === difficulty
	);
	return {
		difficulty,
		names: entries.map((entry) => TEAM_CONTRACT_NAMES[entry]).sort(),
		reward: {
			itemPercent: TEAM_CONTRACT_REWARDS[`${difficulty}ItemPercent` as const],
			xp: TEAM_CONTRACT_REWARDS[`${difficulty}Xp` as const],
		},
	};
});

export function TeamContractsPool() {
	return (
		<ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
			{GROUPS.map(({ difficulty, names, reward }) => (
				<li className="space-y-3 rounded-2xl bg-card p-4" key={difficulty}>
					<h3 className="font-display font-extrabold text-lg uppercase leading-none">
						{DIFFICULTY_NAMES[difficulty]}
					</h3>
					<TeamRewards reward={reward} />
					<p className="text-muted-foreground text-sm">{names.join(", ")}</p>
				</li>
			))}
		</ul>
	);
}
