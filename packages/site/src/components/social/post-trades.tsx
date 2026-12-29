import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { CurrencyText } from "@/components/core/currency-amount";
import { Tf2PostTile } from "@/components/items/tf2-post-tile";
import { formatNumber } from "@/lib/format";
import { ItemLink } from "./post-items";
import type { PostTrade, TradeSide, TradeThing } from "./types";

/** Width of a tile, about, in CSS pixels (announce-trades.css). */
const TILE = 44;

const counted = ({ count = 1, name }: TradeThing): string =>
	count > 1 ? `${formatNumber(count)}x ${name}` : name;

function Thing({ thing }: { thing: TradeThing }) {
	if (thing.item) {
		return (
			<span className="ann-trade-tile">
				<ItemLink item={thing.item} size={TILE} />
			</span>
		);
	}
	return thing.image ? (
		<Tf2PostTile
			count={thing.count}
			image={thing.image}
			label={counted(thing)}
			look={thing.look}
			size={TILE}
			tone={thing.tone}
		/>
	) : (
		<span className="ann-trade-words">
			<CurrencyText>{counted(thing)}</CurrencyText>
		</span>
	);
}

function Side({ name, side }: { name: string; side: TradeSide }) {
	return (
		<div className="ann-trade-side">
			<p className="ann-trade-name">{name}</p>
			<div className="ann-trade-things">
				{side.list.map((thing, index) => (
					<Thing
						// biome-ignore lint/suspicious/noArrayIndexKey: a side is drawn once, and two of its things may have one name
						key={`${thing.name}-${index}`}
						thing={thing}
					/>
				))}
				{side.more > 0 ? (
					<span className="ann-trade-words">+{formatNumber(side.more)}</span>
				) : null}
			</div>
		</div>
	);
}

const isEmpty = ({ list, more }: TradeSide) => list.length === 0 && more === 0;

const sideWords = ({ list }: TradeSide) => list.map(counted).join(", ");

function TradeCard({ trade }: { trade: PostTrade }) {
	const { closed, has, href, wants } = trade;
	const gone = isEmpty(has) && isEmpty(wants);
	if (gone) {
		return (
			<li className="ann-trade" data-closed="">
				<p className="ann-trade-gone">This trade is closed.</p>
			</li>
		);
	}
	const words = `${closed ? "Closed trade" : "Trade"}. Has ${sideWords(has)}. Wants ${sideWords(wants)}`;
	return (
		<li className="ann-trade" data-closed={closed ? "" : undefined}>
			<Link
				aria-label={words}
				className="ann-trade-link"
				href={href as Route}
				prefetch={false}
			/>
			<Side name="Has" side={has} />
			<ArrowRightIcon aria-hidden="true" className="ann-trade-arrow" />
			<Side name="Wants" side={wants} />
			{closed ? <span className="ann-trade-closed">Closed</span> : null}
		</li>
	);
}

/**
 * The trades of a "posted a trade" post (#1369), each a card with both sides
 * that opens the trade. A closed one says so.
 */
export function TradeCards({ trades }: { trades: readonly PostTrade[] }) {
	return (
		<ul className="ann-trades">
			{trades.map((trade) => (
				<TradeCard key={trade.id} trade={trade} />
			))}
		</ul>
	);
}
