import { qualityColor } from "@hype/contracts/items";
import { medalRarity } from "@hype/contracts/medal-rarity";
import { cn } from "@hype/ui/lib/utils";

/**
 * A medal's rarity: a dot in the rarity's colour and its name, as the
 * inventory has it. The name keeps the text colour, which reads on any theme.
 */
export function MedalRarityMark({
	className,
	id,
}: {
	className?: string;
	/** The medal's id. */
	id: string;
}) {
	const quality = medalRarity(id);
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 font-medium leading-tight",
				className
			)}
			data-quality={quality}
		>
			<span
				aria-hidden="true"
				className="size-2 shrink-0 rounded-full"
				style={{ backgroundColor: qualityColor(quality) }}
			/>
			{quality}
		</span>
	);
}
