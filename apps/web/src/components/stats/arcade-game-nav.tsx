import {
	ARCADE_BOARD_GAMES,
	type ArcadeBoardGame,
} from "@hype/contracts/arcade-boards";

import { AdultOnly } from "@/components/age/adult-only";
import {
	ARCADE_BOARD_INFO,
	ARCADE_BOARDS_PATH,
	arcadeBoardPath,
} from "@/config/arcade-boards";

import { ScopeChip } from "./board-scope-bar";

/**
 * All games and one chip per arcade game, above every arcade board. Each
 * choice is a link to a page of its own.
 */
export function ArcadeGameNav({ current }: { current?: ArcadeBoardGame }) {
	return (
		// Phone: one row of chips that scrolls sideways inside itself.
		<nav
			aria-label="Arcade game"
			className="page-bleed mb-4 flex gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
		>
			<ScopeChip active={!current} href={ARCADE_BOARDS_PATH}>
				All games
			</ScopeChip>
			{ARCADE_BOARD_GAMES.map((game) => {
				const chip = (
					<ScopeChip
						active={game === current}
						href={arcadeBoardPath(game)}
						key={game}
					>
						{ARCADE_BOARD_INFO[game].name}
					</ScopeChip>
				);
				return ARCADE_BOARD_INFO[game].chance ? (
					<AdultOnly key={game}>{chip}</AdultOnly>
				) : (
					chip
				);
			})}
		</nav>
	);
}
