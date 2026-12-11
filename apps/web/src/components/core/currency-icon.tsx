import { cn } from "@hype/ui/lib/utils";

/**
 * The painted currency art (public/art/currency, generated once with an image
 * model; the 512px masters sit next to the 96px files used here). Each icon
 * takes the props a lucide icon takes in these spots, so it drops in where
 * `CoinsIcon`, `GemIcon` or `CloverIcon` used to be. The art carries its own
 * colours, so a text colour class has no effect on it.
 *
 * The credits coin is rendered from the 3D gold coin (components/core/coin).
 * `spin` turns it now and then from a 36-frame sprite of the same model
 * (coin.css): one small image, no WebGL, still with reduced motion or the
 * Quiet look. Use it for a coin that stands alone (the header balance), not
 * for every price in a list.
 */
export type Currency =
	| "credits"
	| "gems"
	| "luckycoins"
	| "xp"
	| "battlepass-xp";

export const CURRENCY_ART: Record<Currency, string> = {
	"battlepass-xp": "/art/currency/battlepass-xp-96.webp",
	credits: "/art/currency/credits-96.webp",
	gems: "/art/currency/gems-96.webp",
	luckycoins: "/art/currency/luckycoins-96.webp",
	xp: "/art/currency/xp-96.webp",
};

export function CurrencyIcon({
	currency,
	className,
	spin = false,
}: {
	currency: Currency;
	className?: string;
	"aria-hidden"?: boolean | "true" | "false";
	/** Credits only: the coin turns now and then (coin.css). */
	spin?: boolean;
}) {
	if (spin && currency === "credits") {
		return (
			<span
				aria-hidden="true"
				className={cn(
					"coin-spin inline-block size-4 shrink-0 scale-125",
					className
				)}
			/>
		);
	}
	return (
		// biome-ignore lint/performance/noImgElement: a 4 KB static icon; next/image adds nothing here.
		<img
			alt=""
			aria-hidden="true"
			className={cn(
				"inline-block size-4 shrink-0 scale-125 object-contain",
				className
			)}
			decoding="async"
			draggable={false}
			height={96}
			src={CURRENCY_ART[currency]}
			width={96}
		/>
	);
}

interface IconProps {
	"aria-hidden"?: boolean | "true" | "false";
	className?: string;
}

/** The header's coin: turns now and then (see `spin`). */
export const SpinningCreditsIcon = (props: IconProps) => (
	<CurrencyIcon currency="credits" spin {...props} />
);

export const CreditsIcon = (props: IconProps) => (
	<CurrencyIcon currency="credits" {...props} />
);
export const GemsIcon = (props: IconProps) => (
	<CurrencyIcon currency="gems" {...props} />
);
export const LuckyCoinsIcon = (props: IconProps) => (
	<CurrencyIcon currency="luckycoins" {...props} />
);
