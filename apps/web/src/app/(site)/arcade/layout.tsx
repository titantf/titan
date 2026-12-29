import type { ReactNode } from "react";

import { ArcadeBack } from "@/components/arcade/arcade-back";
import { PlayRewardPop } from "@/components/arcade/play-reward";

/**
 * Every page under /arcade gets the same "Back to <parent>" row in the same
 * spot, rendered once here: a game goes back to the Arcade, a game's history,
 * fairness or round page back to the game. The Arcade itself shows none.
 * The 18+ rule is per game: each game of chance has a layout with ChanceGames
 * (components/age); the Arcade and the games without a stake are open to every
 * player (#1753).
 * PlayRewardPop shows what each play paid in XP (#989). It floats, and stands
 * first here so that the page stays the last child: that one keeps room for the
 * round buttons at its end (components/site/corner.css).
 */
export default function ArcadeLayout({ children }: { children: ReactNode }) {
	return (
		<div className="relative">
			<PlayRewardPop />
			<ArcadeBack />
			{children}
		</div>
	);
}
