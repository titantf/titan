import { isMinor } from "@hype/contracts/age";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { WinningsNote } from "@/components/arcade/winnings-note";
import { getMe } from "@/lib/session";

import { ArcadeAgeGate } from "./arcade-age-gate";

/**
 * Around the pages of every game of chance (the layout of its folder under
 * app/(site)/arcade): a 404 for a player who said they are under 18, and the
 * 18+ question first for a signed-in player without that answer. The API
 * enforces the same (apps/server lib/age-gate.ts). Titan Farm and The Climb
 * are no games of chance and stay outside it (#1753).
 */
export async function ChanceGames({
	children,
	note = true,
}: {
	children: ReactNode;
	/** Off for a game of skill, and for a scene that has the line inside it. */
	note?: boolean;
}) {
	const me = await getMe();
	if (isMinor(me?.age?.bracket)) {
		notFound();
	}
	return (
		<ArcadeAgeGate>
			{note ? (
				<div className="mx-auto w-full max-w-6xl px-4 md:px-6" data-page="">
					<WinningsNote className="pb-4" />
				</div>
			) : null}
			{children}
		</ArcadeAgeGate>
	);
}
