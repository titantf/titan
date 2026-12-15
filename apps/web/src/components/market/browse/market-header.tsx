"use client";

import type { MarketPulse } from "@hype/contracts/market-browse";
import { BROWSE_SEARCH_MAX } from "@hype/contracts/market-browse-limits";
import { Button } from "@hype/ui/components/button";
import { Card } from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { PlusIcon, SearchIcon, TagIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Num } from "@/components/core/num";
import { PageHeader } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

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
					className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					aria-label="Search the Market"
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
		<Card className="min-w-36 flex-1 flex-col-reverse gap-1 px-4" size="sm">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="font-display font-extrabold text-3xl tabular-nums leading-none">
				<Num value={value} />
			</dd>
		</Card>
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
		<dl className="flex flex-wrap gap-2">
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
 * Top of the market page, under its sections (market-tabs.tsx): the page
 * title and, from a tablet up, the two things a player can start here (on a
 * phone those live in the bar that stays on screen, market-browser.tsx),
 * then the search and the live facts as a row of cards.
 */
export function MarketHeader({
	q,
	onSearch,
	facts,
	limited,
	signedIn,
	onSell,
	onCreateBox,
}: {
	q: string;
	onSearch: (q: string) => void;
	facts: MarketPulse["facts"] | null;
	/** Limited offers on sale in the Supply Store; null: not known. */
	limited: number | null;
	signedIn: boolean;
	onSell: () => void;
	onCreateBox: () => void;
}) {
	return (
		<div className="space-y-4">
			<PageHeader
				actions={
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
							<SteamSignInButton
								label="Sign in to buy and sell"
								size="default"
							/>
						)}
					</div>
				}
				className="pb-0"
				description="Buy from other players, sell what you do not use, or trade item for item."
				title="Market"
			/>
			<SearchField onSearch={onSearch} value={q} />
			<Facts facts={facts} limited={limited} />
		</div>
	);
}
