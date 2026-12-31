"use client";

import { cardName } from "@hype/contracts/blackjack-rules";
import { cn } from "@hype/ui/lib/utils";
import { type PointerEvent, useState, useSyncExternalStore } from "react";

import { hoverLift, MovingCard, useZone } from "@/components/beui/card-dealer";
import {
	type DealerCard,
	fanPose,
	PILE,
	pileTilt,
} from "@/components/beui/card-moves";
import { prefersReducedMotion, subscribeReducedMotion } from "@/lib/a11y";
import {
	CardBack,
	CardFace,
	cardBox,
	type RowLook,
	rowPlace,
} from "./titan-card";

const faceOf = ({ face }: DealerCard) =>
	face === null ? null : <CardFace card={face} />;

const never = () => false;

/** The cards of one zone of the table, in a row or a fan. */
export function CardZone({
	apart = false,
	className,
	fan = 0,
	label,
	lifts = false,
	markOf,
	small = false,
	zone,
}: RowLook & {
	className?: string;
	/** Degrees between two cards. */
	fan?: number;
	label: string;
	/** The viewer's own hand: the card under the mouse is lifted. */
	lifts?: boolean;
	/** A class for an open card. */
	markOf?: (card: string) => string | undefined;
	zone: string;
}) {
	const cards = useZone(zone);
	const still = useSyncExternalStore(
		subscribeReducedMotion,
		prefersReducedMotion,
		never
	);
	const [hovered, setHovered] = useState<string | null>(null);
	const over = still ? -1 : cards.findIndex(({ id }) => id === hovered);
	const enter = (id: string) => (event: PointerEvent) => {
		if (event.pointerType === "mouse") {
			setHovered(id);
		}
	};
	return (
		<ul aria-label={label} className={cn("flex", apart && "gap-1", className)}>
			{cards.map((card, at) => (
				<li
					className={cn(
						rowPlace(at, cards.length, { apart, small }),
						card.face !== null && markOf?.(card.face)
					)}
					key={card.id}
					onPointerEnter={lifts ? enter(card.id) : undefined}
					onPointerLeave={lifts ? () => setHovered(null) : undefined}
				>
					<MovingCard
						{...fanPose(at, cards.length, fan)}
						back={<CardBack />}
						card={card}
						className={cardBox(small)}
						face={faceOf(card)}
						lift={lifts ? hoverLift(at, over) : undefined}
					>
						<span className="sr-only">
							{card.face === null ? "Hidden card" : cardName(card.face)}
						</span>
					</MovingCard>
				</li>
			))}
		</ul>
	);
}

/** The two closed cards of a player. Nobody has been told which they are. */
export function ClosedCards({
	fan,
	name,
	zone,
}: {
	fan: number;
	name: string;
	zone: string;
}) {
	const cards = useZone(zone);
	return (
		<span className="flex shrink-0">
			{cards.map((card, at) => (
				<span
					className={rowPlace(at, cards.length, { small: true })}
					key={card.id}
				>
					<MovingCard
						{...fanPose(at, cards.length, fan)}
						back={<CardBack />}
						card={card}
						className={cardBox(true)}
						face={null}
					/>
				</span>
			))}
			<span className="sr-only">{name} has two closed cards</span>
		</span>
	);
}

const DECK = ["bottom", "low", "high", "top"];

/** Where every card comes from. A drawing: it knows no card. */
export function CardDeck({ className }: { className?: string }) {
	return (
		<span
			aria-hidden="true"
			className={cn("titan-well block", className)}
			data-card-deck=""
		>
			{DECK.map((id, at) => (
				<span
					className={cn(cardBox(false), "absolute")}
					key={id}
					style={{ left: -at, top: -at }}
				>
					<CardBack />
				</span>
			))}
		</span>
	);
}

/** The cards of the hand before, as they were thrown there. */
export function CardPile({ className }: { className?: string }) {
	const cards = useZone(PILE);
	return (
		<span
			aria-hidden="true"
			className={cn("titan-well titan-pile block", className)}
		>
			{cards.map((card) => (
				<MovingCard
					back={<CardBack />}
					card={card}
					className={cn(cardBox(false), "absolute inset-0")}
					face={faceOf(card)}
					key={card.id}
					tilt={pileTilt(card.id)}
				/>
			))}
		</span>
	);
}
