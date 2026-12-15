import { isMinor } from "@hype/contracts/age";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ArcadeAgeGate } from "@/components/age/arcade-age-gate";
import { ArcadeBack } from "@/components/arcade/arcade-back";
import { getFeatureFlags } from "@/lib/feature-flags";
import { getMe } from "@/lib/session";

/**
 * Every page under /arcade gets the same "Back to <parent>" row in the same
 * spot, rendered once here: a game goes back to the Arcade, a game's history,
 * fairness or round page back to the game. The Arcade itself shows none.
 * The casino, crates and arcade are 18+: every page is a 404 while the
 * `arcade` kill switch is off and for a player who said they are under 18,
 * and a signed-in player without the 18+ answer is asked once first
 * (ArcadeAgeGate). The API enforces the same (apps/server lib/age-gate.ts).
 */
export default async function ArcadeLayout({
	children,
}: {
	children: ReactNode;
}) {
	const [flags, me] = await Promise.all([getFeatureFlags(), getMe()]);
	if (!flags.arcade || isMinor(me?.age?.bracket)) {
		notFound();
	}
	return (
		<div className="relative">
			<ArcadeBack />
			<ArcadeAgeGate>{children}</ArcadeAgeGate>
		</div>
	);
}
