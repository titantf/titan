/**
 * Every number Fort Fortune shows goes through this file, so the arcade-wide
 * rule lives in one place and the shared formatter can replace it in one line.
 * Below 10,000 a number is shown in full with separators; from 10,000 up it is
 * compact with at most one decimal (12.3K, 4.5M, 1.2B). The exact value always
 * stays in the tooltip and in what a screen reader reads.
 */
import { formatNumber } from "@/lib/format";

const COMPACT_FROM = 10_000;
const compact = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 1,
	notation: "compact",
});
const plural = new Intl.PluralRules("en-US");

/** The exact value with separators, for tooltips, labels and screen readers. */
export const ffExact = (value: number): string => formatNumber(value);

/** The short value a player sees. */
export const ffShort = (value: number): string =>
	Math.abs(value) < COMPACT_FROM ? formatNumber(value) : compact.format(value);

/** "12.3K coins" on screen; pick `ffExact` for text that is only read aloud. */
export const ffCount = (
	value: number,
	one: string,
	other = `${one}s`
): string =>
	`${ffShort(value)} ${plural.select(value) === "one" ? one : other}`;

/**
 * A number on screen. When the short form differs from the exact one, the
 * exact value is the tooltip and the text a screen reader reads.
 */
export function FfNum({
	prefix = "",
	suffix = "",
	value,
}: {
	prefix?: string;
	suffix?: string;
	value: number;
}) {
	const short = ffShort(value);
	const exact = ffExact(value);
	if (short === exact) {
		return (
			<>
				{prefix}
				{short}
				{suffix}
			</>
		);
	}
	return (
		<span className="ff-num" title={`${prefix}${exact}${suffix}`}>
			<span aria-hidden="true">
				{prefix}
				{short}
				{suffix}
			</span>
			<span className="sr-only">
				{prefix}
				{exact}
				{suffix}
			</span>
		</span>
	);
}
