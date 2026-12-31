"use client";

import { Fragment } from "react";

import type { SideAnswers } from "./profile-side";
import {
	type LateSection,
	type SidePlayer,
	sideCards,
} from "./profile-side-cards";

/** The sections of ./late-sections with their answers, in the same order. */
export function LateSectionList({
	player,
	sections,
	side,
}: {
	player: SidePlayer;
	sections: LateSection[];
	side: SideAnswers;
}) {
	const cards = sideCards(player, side);
	return sections.map(({ card, id }) => (
		<Fragment key={id}>{cards[id] ?? card}</Fragment>
	));
}
