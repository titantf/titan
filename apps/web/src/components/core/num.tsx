import {
	compactCents,
	compactNumber,
	fullCents,
	fullNumber,
} from "@hype/contracts/number-format";

/**
 * A shortened figure that still carries its exact value: "4.5M" on screen,
 * "4,512,300" on hover (title) and for screen readers. Below 10,000 nothing
 * is shortened, so it renders the plain text with no extra markup.
 */
function Short({
	className,
	exact,
	short,
	suffix = "",
}: {
	className?: string;
	exact: string;
	short: string;
	suffix?: string;
}) {
	if (exact === short) {
		return className ? (
			<span className={className}>
				{short}
				{suffix}
			</span>
		) : (
			<>
				{short}
				{suffix}
			</>
		);
	}
	return (
		<span className={className} title={`${exact}${suffix}`}>
			<span aria-hidden="true">
				{short}
				{suffix}
			</span>
			<span className="sr-only">
				{exact}
				{suffix}
			</span>
		</span>
	);
}

/** XP, gems, coins, scores, counts: "9,999", "12.3K", "4.5M" (exact on hover). */
export function Num({
	className,
	suffix,
	value,
}: {
	className?: string;
	/** Text after the number, kept in the title too (" XP"). */
	suffix?: string;
	value: number;
}) {
	return (
		<Short
			className={className}
			exact={fullNumber(value)}
			short={compactNumber(value)}
			suffix={suffix}
		/>
	);
}

/** Titan Credits from integer cents: "$4,031.70", "$976.4K" (exact on hover). */
export function Credits({
	cents,
	className,
	unit = false,
}: {
	cents: number;
	className?: string;
	/** Adds " credits" where credits sit next to real money. */
	unit?: boolean;
}) {
	return (
		<Short
			className={className}
			exact={fullCents(cents)}
			short={compactCents(cents)}
			suffix={unit ? " credits" : ""}
		/>
	);
}

/**
 * Levels are an identity, so they are never shortened: "Level 11,756", not
 * "Level 11.7K", in menus, cards and lists alike.
 */
export function LevelNum({
	className,
	value,
}: {
	className?: string;
	value: number;
}) {
	const text = fullNumber(value);
	return className ? <span className={className}>{text}</span> : text;
}
