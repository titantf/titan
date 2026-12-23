// The reward items of a contract: each with its picture and its name
// ("2 Rare Party Hats"), as the game prints them.
import type { RewardView } from "@hype/contracts/challenges";
import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";

import { ItemThumb } from "@/components/items/item-thumb";
import { ColouredText } from "@/components/name-tags/coloured-text";

export function RewardChips({
	className,
	rewards,
}: {
	className?: string;
	rewards: readonly RewardView[];
}) {
	return rewards.length > 0 ? (
		<ul
			aria-label="Reward items"
			className={cn("flex flex-wrap gap-x-3 gap-y-1.5", className)}
		>
			{rewards.map((r) => (
				<li
					className="flex min-w-0 items-center gap-1.5 text-sm"
					key={r.itemId}
				>
					{/* A tag, a title or a song is drawn from its name. */}
					<span aria-hidden="true" className="contents">
						<ItemThumb
							alt={plainText(r.name)}
							image={r.image}
							preview={false}
							quality={r.quality}
							size={32}
						/>
					</span>
					<span className="min-w-0 truncate">
						<ColouredText text={r.label} />
					</span>
				</li>
			))}
		</ul>
	) : null;
}
