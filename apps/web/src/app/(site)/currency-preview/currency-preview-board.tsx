"use client";

import { Coin3D, type Coin3DCurrency } from "@/components/core/coin/coin-3d";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { PageContainer, PageHeader } from "@/components/site/page-header";

const ROWS: { currency: Coin3DCurrency; label: string }[] = [
	{ currency: "credits", label: "Credits" },
	{ currency: "luckycoins", label: "Lucky coins" },
	{ currency: "gems", label: "Gems" },
];

export function CurrencyPreviewBoard() {
	return (
		<PageContainer>
			<PageHeader
				description="Live 3D, spinning icon and still, for each currency."
				title="Currency preview"
			/>
			<ul className="grid gap-4 sm:grid-cols-3">
				{ROWS.map(({ currency, label }) => (
					<li
						className="flex flex-col items-center gap-4 rounded-xl bg-card p-6"
						data-currency={currency}
						key={currency}
					>
						<Coin3D currency={currency} label={label} size={160} />
						<div className="flex items-end gap-4">
							<Coin3D currency={currency} size={44} />
							<Coin3D currency={currency} size={30} />
							<CurrencyIcon className="size-5" currency={currency} spin />
							<CurrencyIcon className="size-4" currency={currency} />
						</div>
						<p className="font-display font-extrabold text-lg uppercase">
							{label}
						</p>
					</li>
				))}
			</ul>
		</PageContainer>
	);
}
