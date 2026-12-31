"use client";

// The one way out of "not enough" (#2057): a button that opens the exchange
// with what is missing filled in, and leads back to the purchase with its
// choices kept. It never exchanges or buys anything by itself.

import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentProps, useSyncExternalStore } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { useKeepChoices } from "@/hooks/use-kept-choices";
import type { Keep } from "@/lib/kept-choices";

import { type NeedCurrency, needHref } from "./pairs";

interface Missing {
	/** What the player still has to receive: credits in cents, or whole gems. */
	amount: number;
	/** The page that shows the thing again; without it, the page on screen. */
	back?: string;
	currency: NeedCurrency;
	/** What the player picked, given back by `useKeptChoices`. */
	keep?: Keep;
}

const never = () => () => undefined;

/** The page on screen with its filters. */
function useHere(): string {
	const path = usePathname();
	return useSyncExternalStore(
		never,
		() => `${window.location.pathname}${window.location.search}`,
		() => path
	);
}

/** The same as a plain link, for a place with a button style of its own. */
export function GetCurrencyLink({
	amount,
	back,
	children,
	currency,
	keep,
	onClick,
	...props
}: Missing & Omit<ComponentProps<"a">, "href">) {
	const here = useHere();
	const keepChoices = useKeepChoices();
	return (
		<Link
			{...props}
			href={needHref({ amount, back: back ?? here, currency }) as Route}
			onClick={(event) => {
				if (keep) {
					keepChoices(keep);
				}
				onClick?.(event);
			}}
		>
			{children ?? `Get ${currency}`}
		</Link>
	);
}

/** "Get credits" or "Get gems", in place of a buy button that can't work. */
export function GetCurrencyButton({
	amount,
	back,
	children,
	currency,
	keep,
	...props
}: Missing &
	Pick<
		ComponentProps<typeof Button>,
		"children" | "className" | "size" | "variant"
	>) {
	return (
		<Button
			{...props}
			nativeButton={false}
			render={
				<GetCurrencyLink
					amount={amount}
					back={back}
					currency={currency}
					keep={keep}
				>
					{children}
				</GetCurrencyLink>
			}
		/>
	);
}

/** Why the button is there: "Price 9 credits. You need 5 credits more." */
export const MissingNote = ({
	amount,
	className = "text-muted-foreground text-xs",
	currency,
	price,
}: Pick<Missing, "amount" | "currency"> & {
	className?: string;
	/** Only where the button was the one place that showed it. */
	price?: number;
}) => (
	<p className={className}>
		{price === undefined ? null : (
			<>
				Price <CurrencyAmount amount={price} currency={currency} />.{" "}
			</>
		)}
		You need <CurrencyAmount amount={amount} currency={currency} /> more.
	</p>
);
