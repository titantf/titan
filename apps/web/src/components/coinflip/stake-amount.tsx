import { cn } from "@hype/ui/lib/utils";
import { CurrencyAmount } from "@/components/core/currency-amount";

/**
 * What a game was played for: Lucky Coins, or the credits value of the items
 * in a game from before Lucky Coins (`coins` is 0 there, and so is `cents` when
 * the items had no price).
 */
export function StakeAmount({
	coins,
	cents,
	className,
}: {
	coins: number;
	cents: number;
	className?: string;
}) {
	const items = coins === 0;
	return (
		<CurrencyAmount
			amount={items ? cents : coins}
			className={cn("font-mono", className)}
			currency={items ? "credits" : "luckycoins"}
		/>
	);
}
