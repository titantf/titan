import { cn } from "@hype/ui/lib/utils";
import { FlagIcon } from "lucide-react";

import { CurrencyIcon } from "@/components/core/currency-icon";
import { formatCredits, formatNumber } from "@/lib/format";

import type { ContractReward } from "../types";

const CHIP =
	"inline-flex h-7 items-center gap-1.5 rounded-md bg-tint pr-2 pl-1.5 font-semibold text-xs tabular-nums";

/**
 * What a medal pays: guild XP for the guild (the flag), then credits and
 * battle pass XP for each member who met the minimum.
 */
export function RewardChips({
	className,
	label,
	reward,
}: {
	className?: string;
	/** "Silver pays", "Gold pays in total". */
	label: string;
	reward: ContractReward;
}) {
	return (
		<ul
			aria-label={label}
			className={cn("flex flex-wrap items-center gap-1.5", className)}
		>
			<li className={CHIP}>
				<FlagIcon aria-hidden="true" className="size-3.5 text-(--guild)" />
				{formatNumber(reward.guildXp)}
				<span className="text-muted-foreground font-normal">guild XP</span>
			</li>
			{reward.credits > 0 ? (
				<li className={CHIP}>
					<CurrencyIcon className="size-4" currency="credits" />
					{formatCredits(reward.credits)}
					<span className="sr-only"> credits for each member</span>
				</li>
			) : null}
			{reward.battlepassXp > 0 ? (
				<li className={CHIP}>
					<CurrencyIcon className="size-4" currency="battlepass-xp" />
					{formatNumber(reward.battlepassXp)}
					<span className="text-muted-foreground font-normal">XP</span>
					<span className="sr-only"> battle pass XP for each member</span>
				</li>
			) : null}
		</ul>
	);
}
