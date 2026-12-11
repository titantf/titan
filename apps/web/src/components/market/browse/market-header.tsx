"use client";

import type { MarketPulse } from "@hype/contracts/market-browse";
import { BROWSE_SEARCH_MAX } from "@hype/contracts/market-browse-limits";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { PlusIcon, SearchIcon, TagIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { formatNumber } from "@/lib/format";

const TITLE =
	"text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.75rem)] uppercase leading-[0.95]";
/** Wait this long after the last key before the list is asked again. */
const SEARCH_DELAY_MS = 300;

/**
 * The search field of the market. Typing asks the list after a short pause;
 * Enter asks at once. When the search changes from outside (Back, a cleared
 * filter) the field follows, unless it already says the same.
 */
function SearchField({
	value,
	onSearch,
}: {
	value: string;
	onSearch: (q: string) => void;
}) {
	const [text, setText] = useState(value);
	const [seen, setSeen] = useState(value);
	if (seen !== value) {
		setSeen(value);
		if (text.trim() !== value) {
			setText(value);
		}
	}
	useEffect(() => {
		const next = text.trim();
		if (next === value) {
			return;
		}
		const timer = setTimeout(() => onSearch(next), SEARCH_DELAY_MS);
		return () => clearTimeout(timer);
	}, [text, value, onSearch]);
	return (
		<search>
			<form
				className="relative"
				onSubmit={(event) => {
					event.preventDefault();
					onSearch(text.trim());
				}}
			>
				<SearchIcon
					aria-hidden="true"
					className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
				/>
				<Input
					aria-label="Search the Marketplace"
					className="h-11 rounded-full pr-10 pl-10 text-base sm:text-sm"
					enterKeyHint="search"
					maxLength={BROWSE_SEARCH_MAX}
					onChange={(event) => setText(event.target.value)}
					placeholder="Search by item name or quality"
					value={text}
				/>
				{text ? (
					<Button
						aria-label="Clear the search"
						className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full"
						onClick={() => {
							setText("");
							onSearch("");
						}}
						size="icon-sm"
						type="button"
						variant="ghost"
					>
						<XIcon />
					</Button>
				) : null}
			</form>
		</search>
	);
}

function Fact({ value, label }: { value: number; label: string }) {
	return (
		<div className="bg-tint flex min-w-36 flex-1 flex-col-reverse rounded-2xl px-4 py-3">
			<dt className="text-muted-foreground pt-1 text-xs">{label}</dt>
			<dd className="font-display text-3xl leading-none font-extrabold tabular-nums">
				{formatNumber(value)}
			</dd>
		</div>
	);
}

/**
 * What matters on the market right now, as numbers from the live routes: the
 * list's own `pulse` and the Supply Store's limited offers. A number whose
 * route did not answer is left out, never made up.
 */
function Facts({
	facts,
	limited,
}: {
	facts: MarketPulse["facts"] | null;
	limited: number | null;
}) {
	if (!facts && limited === null) {
		return null;
	}
	return (
		<dl className="flex flex-wrap gap-2 pt-4">
			{facts ? (
				<>
					<Fact
						label={facts.forSale === 1 ? "item for sale" : "items for sale"}
						value={facts.forSale}
					/>
					<Fact label="sold in the last 24 hours" value={facts.sold24h} />
					<Fact
						label={
							facts.openOrders === 1 ? "open buy order" : "open buy orders"
						}
						value={facts.openOrders}
					/>
				</>
			) : null}
			{limited === null ? null : (
				<Fact
					label={limited === 1 ? "limited offer live" : "limited offers live"}
					value={limited}
				/>
			)}
		</dl>
	);
}

/**
 * Top of the market page: the name, the search, the live facts and, from a
 * tablet up, the two things a player can start here. On a phone those live
 * in the bar that stays on screen (market-browser.tsx).
 */
export function MarketHeader({
	q,
	onSearch,
	facts,
	limited,
	signedIn,
	onSell,
	onCreateBox,
	children,
}: {
	q: string;
	onSearch: (q: string) => void;
	facts: MarketPulse["facts"] | null;
	/** Limited offers on sale in the Supply Store; null: not known. */
	limited: number | null;
	signedIn: boolean;
	onSell: () => void;
	onCreateBox: () => void;
	/** The tabs, at the foot of the header. */
	children?: ReactNode;
}) {
	return (
		<header className="bg-card rounded-3xl p-4 sm:p-6">
			<div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-4">
				<div className="min-w-0 space-y-1.5">
					<h1 className={TITLE}>Marketplace</h1>
					<p className="text-muted-foreground max-w-prose text-[15px]">
						Buy from other players, sell what you do not use, or trade item for
						item.
					</p>
				</div>
				<div className="hidden items-center gap-2 md:flex">
					{signedIn ? (
						<>
							<Button onClick={onCreateBox} variant="outline">
								<PlusIcon data-icon="inline-start" />
								Create a mystery box
							</Button>
							<Button onClick={onSell}>
								<TagIcon data-icon="inline-start" />
								Sell an item
							</Button>
						</>
					) : (
						<SteamSignInButton label="Sign in to buy and sell" size="default" />
					)}
				</div>
			</div>
			<SearchField onSearch={onSearch} value={q} />
			<Facts facts={facts} limited={limited} />
			{children ? <div className="pt-4">{children}</div> : null}
		</header>
	);
}
