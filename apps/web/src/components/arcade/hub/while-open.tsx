"use client";

import type { ArcadeOverviewGame } from "@hype/contracts/arcade-overview";
import type { ReactNode } from "react";

import { useArcadeOverview } from "./overview-provider";

/**
 * The card of a game that is open for a season only. It goes by the live
 * status, not by what the page was made with, so it leaves a page that was
 * open when the season ended.
 */
export function WhileOpen({
	children,
	game,
}: {
	children: ReactNode;
	game: ArcadeOverviewGame;
}) {
	return useArcadeOverview().overview?.[game] ? children : null;
}
