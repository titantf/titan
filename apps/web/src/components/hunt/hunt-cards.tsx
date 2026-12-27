import type {
	HuntCard,
	HuntCardView,
	HuntHolder,
	HuntView,
} from "@hype/contracts/hunt";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { ViewerDate } from "@/components/core/viewer-date";
import { auctionHref } from "@/components/market/auctions/views";
import { mapHref, prettyMap } from "@/components/servers/rotation-model";
import { PlayerCell } from "@/components/stats/player-cell";

import { type CardState, cardState, PLACE_WORDS } from "./hunt-words";

import "./hunt.css";

function Yours({ className }: { className?: string }) {
	return (
		<span className={cn("hunt-card-yours", className)}>
			<CheckIcon aria-hidden="true" className="size-3" strokeWidth={3} />
			Yours
		</span>
	);
}

/** One card: its class in Titan's own render, bright once it is found. */
function CardFace({
	card,
	image,
	name,
	state,
	yours,
}: {
	card: number;
	image: string;
	name: string;
	state: CardState;
	yours?: boolean;
}) {
	return (
		<div className="hunt-float">
			<div className="hunt-card" data-state={state}>
				<span aria-hidden="true" className="hunt-card-number">
					{card}
				</span>
				{/* biome-ignore lint/performance/noImgElement: a small still from our own public folder, already a webp at its drawn size */}
				<img
					alt=""
					className="hunt-card-art"
					decoding="async"
					height={400}
					src={`/${image}`}
					width={320}
				/>
				<span className="hunt-card-name">{name}</span>
				{yours ? (
					<Yours className="absolute top-1.5 right-1.5 hidden sm:inline-flex" />
				) : null}
			</div>
		</div>
	);
}

/** Where the holder keeps the card, when that is not their inventory. */
function Place({
	card: { itemId },
	holder: { auctionId, place },
	running,
}: {
	card: HuntCardView;
	holder: HuntHolder;
	running: boolean;
}) {
	if (place === "inventory") {
		return null;
	}
	const words = PLACE_WORDS[place];
	let href: Route | null = null;
	if (place === "listing") {
		href = `/market/${itemId}` as Route;
	} else if (auctionId) {
		href = auctionHref(auctionId);
	}
	return (
		<p className="text-pretty text-muted-foreground">
			{href ? (
				<Link
					className="inline-block py-1 font-semibold text-foreground underline underline-offset-4"
					href={href}
				>
					{words}
				</Link>
			) : (
				words
			)}
			{running ? ", does not count now" : null}
		</p>
	);
}

/** Who holds it now, then who found it (when that is somebody else) and where. */
function FoundCard({
	card,
	running,
}: {
	card: HuntCardView;
	running: boolean;
}) {
	const { foundAt, foundBy, foundMap, holder } = card;
	const passedOn =
		foundBy !== null && foundBy.steamId !== holder?.player.steamId;
	return (
		<>
			{holder ? (
				<div>
					<p className="text-muted-foreground">Held by</p>
					<div className="mt-1.5 text-sm">
						<PlayerCell player={holder.player} showLevel={false} />
					</div>
					<Place card={card} holder={holder} running={running} />
				</div>
			) : (
				<p className="font-semibold text-foreground text-sm">
					Nobody holds it right now
				</p>
			)}
			<div className="text-muted-foreground">
				{passedOn ? (
					<>
						<p>Found by</p>
						<PlayerCell player={foundBy} showLevel={false} />
					</>
				) : null}
				<p className="flex flex-wrap items-baseline gap-x-1.5">
					<span>
						{passedOn ? "On" : "Found"}
						{foundMap ? (
							<>
								{passedOn ? " " : " on "}
								<Link
									className="inline-block py-1 underline-offset-4 hover:underline"
									href={mapHref(foundMap)}
								>
									{prettyMap(foundMap)}
								</Link>
							</>
						) : null}
						{foundMap ? "," : null}
					</span>
					<ViewerDate at={foundAt} format="time" />
				</p>
			</div>
		</>
	);
}

function Slot({
	card,
	children,
	className,
	state,
}: {
	card: number;
	children: ReactNode;
	className?: string;
	state: CardState;
}) {
	return (
		<li
			className={cn("hunt-slot min-w-0", className)}
			data-state={state}
			style={
				{ "--i": card - 1, "--side": ((card - 1) % 3) - 1 } as CSSProperties
			}
		>
			{children}
		</li>
	);
}

/**
 * The nine cards of a hunt and who holds each; `held` are the ones this player
 * has now. On a phone they are rows, so there is room for the players.
 */
export function HuntCards({
	held,
	hunt,
}: {
	held: readonly number[];
	hunt: HuntView;
}) {
	const running = hunt.state === "running";
	return (
		<section aria-labelledby="hunt-cards" className="space-y-4">
			<div className="flex items-baseline justify-between gap-4">
				<h2
					className="scroll-mt-24 font-display font-extrabold text-2xl uppercase leading-none"
					id="hunt-cards"
				>
					The cards
				</h2>
				<p className="font-semibold text-sm tabular-nums">
					{hunt.found} of {hunt.cards.length} found
				</p>
			</div>
			<ol className="hunt-cards" data-rows>
				{hunt.cards.map((card) => {
					const state = cardState(card, hunt.now);
					const yours = held.includes(card.card);
					return (
						<Slot
							card={card.card}
							className="flex gap-4 sm:block"
							key={card.card}
							state={state}
						>
							{/* The heading next to it says the same. */}
							<div aria-hidden="true" className="hunt-face">
								<CardFace
									card={card.card}
									image={card.image}
									name={card.name}
									state={state}
									yours={yours}
								/>
							</div>
							<div className="min-w-0 flex-1 space-y-1.5 text-xs sm:mt-3">
								<h3 className="flex items-center gap-2 font-semibold text-base sm:sr-only">
									{card.name}
									{yours ? <Yours /> : null}
								</h3>
								{state === "out" ? (
									<p className="font-semibold text-sm">Out there now</p>
								) : null}
								{state === "hidden" ? (
									<p className="text-muted-foreground text-sm">Not found yet</p>
								) : null}
								{state === "found" ? (
									<FoundCard card={card} running={running} />
								) : null}
							</div>
						</Slot>
					);
				})}
			</ol>
		</section>
	);
}

/** The same nine face down, before the first hunt. */
export function HuntCardsToCome({ cards }: { cards: readonly HuntCard[] }) {
	return (
		<ol aria-label="The nine cards" className="hunt-cards">
			{cards.map(({ card, image, name }) => (
				<Slot card={card} key={card} state="hidden">
					<CardFace card={card} image={image} name={name} state="hidden" />
				</Slot>
			))}
		</ol>
	);
}
