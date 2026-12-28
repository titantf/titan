import type { WeaponDexCard } from "@hype/contracts/weapons/dex";
import { Progress } from "@hype/ui/components/progress";

import { completionPercent } from "@/components/inventory/constants";
import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { formatNumber } from "@/lib/format";

import { foundProgress } from "./dex-list";

const TITLE = "weapon-progress-title";

/** How many of the weapons a player can get the viewer has found (#4586). */
export function WeaponProgress({
	cards,
	mine,
}: {
	cards: readonly WeaponDexCard[];
	mine: ReadonlySet<number>;
}) {
	const { found, total } = foundProgress(cards, mine);
	return (
		<section aria-labelledby={TITLE} className={PANEL}>
			<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				<h2 className={PANEL_TITLE} id={TITLE}>
					Your weapons
				</h2>
				<p className="font-medium text-sm tabular-nums">
					{formatNumber(found)} of {formatNumber(total)} found
				</p>
			</div>
			<Progress
				aria-label="Weapons found"
				className="mt-3"
				value={completionPercent(found, total)}
			/>
		</section>
	);
}

/** In its place for a viewer who is signed out. */
export function WeaponSignIn() {
	return (
		<section
			aria-labelledby={TITLE}
			className={`${PANEL} flex flex-wrap items-center justify-between gap-3`}
		>
			<div className="min-w-0 space-y-1.5">
				<h2 className={PANEL_TITLE} id={TITLE}>
					Your weapons
				</h2>
				<p className="text-muted-foreground text-sm">
					Sign in to see which weapons you have found.
				</p>
			</div>
			<SteamSignInButton />
		</section>
	);
}
