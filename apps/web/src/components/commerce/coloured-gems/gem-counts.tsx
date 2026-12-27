import type {
	ColouredGemCurrency,
	GemColour,
} from "@hype/contracts/coloured-gem-rules";

import { CurrencyAmount } from "@/components/core/currency-amount";

export interface GemCount {
	balance: number;
	colour: GemColour;
	currency: ColouredGemCurrency;
}

/**
 * How many gems of each colour, on the wallet card. The four gems are one
 * picture in four colours, so each has its colour in words under it. Sizes
 * follow the card's big figure.
 */
export function GemCounts({ rows }: { rows: readonly GemCount[] }) {
	return (
		<span className="flex items-start gap-[0.6em] text-[0.6em]">
			{rows.map((row) => (
				<span className="flex flex-col gap-0.5" key={row.colour}>
					<CurrencyAmount amount={row.balance} currency={row.currency} />
					<span className="font-sans font-semibold text-[max(10px,0.55em)] capitalize leading-none">
						{row.colour}
					</span>
				</span>
			))}
		</span>
	);
}
