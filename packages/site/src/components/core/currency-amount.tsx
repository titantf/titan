import { compactCents, compactNumber } from "@hype/contracts/number-format";
import { cn } from "@hype/ui/lib/utils";
import type { ReactElement, ReactNode } from "react";

import { type Currency, CurrencyIcon } from "@/components/core/currency-icon";
import {
	currencyWords,
	shortCredits,
	splitCurrency,
} from "@/components/core/currency-words";

/**
 * The icon and the number; the words are for the tooltip and screen readers.
 * A flex box stands on the line of its first item, which would be the icon: the
 * empty space before it (it takes back the gap) puts the number on the
 * same line as the words around it. The line of an `<s>` does not go into a
 * flex box either, so the number of an old price draws its own.
 */
function Marked({
	bare = false,
	children,
	className,
	currency,
	iconClassName,
	words,
}: {
	bare?: boolean;
	children: ReactNode;
	className?: string;
	currency: Currency;
	iconClassName?: string;
	words: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-[0.3em] whitespace-nowrap align-baseline tabular-nums before:-me-[0.3em] before:w-0 before:whitespace-pre before:content-['_'] [s_&>span]:line-through",
				className
			)}
			title={words}
		>
			{bare ? null : (
				<CurrencyIcon
					className={cn("size-[1em] scale-110", iconClassName)}
					currency={currency}
				/>
			)}
			<span aria-hidden="true">{children}</span>
			<span className="sr-only">{words}</span>
		</span>
	);
}

/**
 * One currency amount the same way everywhere: the currency icon and the
 * number ([gem] 3,000), never "3,000 gems" as text. The name is in the
 * tooltip and read out to screen readers, with the exact number of a
 * shortened one ("12.3K"). Credits take integer cents and show as dollars, a
 * whole amount without its cents ("$5"). The icon is 1em by default, so it follows the text size; pass
 * `iconClassName` to size it on its own.
 */
export function CurrencyAmount({
	amount,
	bare,
	className,
	currency,
	iconClassName,
	sign = "",
}: {
	amount: number;
	/** No icon: a big coin of the same currency already stands beside it. */
	bare?: boolean;
	className?: string;
	currency: Currency;
	iconClassName?: string;
	/** "+" or "-" before the number (rewards, ledger lines). */
	sign?: "" | "+" | "-";
}) {
	return (
		<Marked
			bare={bare}
			className={className}
			currency={currency}
			iconClassName={iconClassName}
			words={`${sign}${currencyWords(currency, amount)}`}
		>
			{sign}
			{currency === "credits"
				? shortCredits(compactCents(amount))
				: compactNumber(amount)}
		</Marked>
	);
}

/**
 * A sentence with its amounts drawn like `CurrencyAmount`: "It costs 3,000
 * gems." shows the gem icon and 3,000. For text that is made elsewhere, such
 * as the server's messages. Toasts and confirm dialogs do this themselves.
 * A skeleton's copy of the page hands the text over as a list of one.
 */
export function CurrencyText({
	children,
}: {
	children: string | readonly string[];
}) {
	const text = typeof children === "string" ? children : children.join("");
	let at = 0;
	return splitCurrency(text).map((part) => {
		if (typeof part === "string") {
			at += part.length;
			return part;
		}
		const key = at;
		at += part.words.length;
		return (
			<Marked currency={part.currency} key={key} words={part.words}>
				{part.figure}
			</Marked>
		);
	});
}

/**
 * `CurrencyText` where a text may also be drawn already, or be left out. A
 * text without an amount stays the text.
 */
export function withCurrency<T>(text: T): T | ReactElement {
	return typeof text === "string" &&
		splitCurrency(text).some((part) => typeof part !== "string") ? (
		<CurrencyText>{text}</CurrencyText>
	) : (
		text
	);
}
