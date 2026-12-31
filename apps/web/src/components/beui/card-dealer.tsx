// From beui.dev/components/blocks/card-dealer (MIT, see LICENSE in this
// folder). Kept: the card with its arc and its flip in flight, the springs, the
// stagger, the fan, the hover lift and the zones that only data moves. Changed
// for titan.tf: a zone is a place in the page's own layout instead of a fixed
// spot on one stage, so a table has as many hands as it needs and none of them
// can lie over another. A card that is new flies from the deck, one that is
// gone flies to the pile, and the first look shows the table as it lies.
"use client";

import { cn } from "@hype/ui/lib/utils";
import { motion } from "motion/react";
import {
	type CSSProperties,
	createContext,
	type ReactNode,
	use,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

import { CardTable, FACE_DOWN, HOP, newValues } from "./card-flight";
import {
	type Deal,
	type DealerCard,
	type FanPose,
	firstDeal,
	landedAfter,
	nextDeal,
	PILE,
} from "./card-moves";

/* -------------------------------- the table ------------------------------- */

const TableContext = createContext<{ deal: Deal; table: CardTable } | null>(
	null
);

function useCardTable() {
	const found = use(TableContext);
	if (!found) {
		throw new Error("A card zone needs a CardDealer around it");
	}
	return found;
}

/** The cards that lie in `zone` now. */
export function useZone(zone: string): readonly DealerCard[] {
	const { deal } = useCardTable();
	return zone === PILE
		? deal.pile
		: deal.cards.filter((card) => card.zone === zone);
}

/**
 * A card table. `cards` is all there is to it: a card with another `zone` arcs
 * across the table to its new place, and one that gets a face flips over. The
 * zones inside read their own cards (`useZone`) and draw each as a
 * `MovingCard`. `--late` is when the last card of a deal lies there.
 */
export function CardDealer({
	cards,
	children,
	className,
}: {
	cards: readonly DealerCard[];
	children: ReactNode;
	className?: string;
}) {
	const stageRef = useRef<HTMLDivElement>(null);
	const [table] = useState(() => new CardTable());
	const [last, setLast] = useState(() => firstDeal(cards));
	const deal = nextDeal(last, cards);
	if (deal !== last) {
		setLast(deal);
	}

	// Every commit can move the zones, so there is no list of what it needs.
	useLayoutEffect(() => {
		if (stageRef.current) {
			table.lay(stageRef.current, deal);
		}
	});

	useEffect(() => {
		const stage = stageRef.current;
		if (!stage) {
			return;
		}
		const observer = new ResizeObserver(() => table.measure(stage));
		observer.observe(stage);
		return () => observer.disconnect();
	}, [table]);

	return (
		<TableContext value={{ deal, table }}>
			<div
				// isolate: card z-indices only order cards against each other, so the
				// table never draws over sticky page chrome such as a header.
				className={cn("relative isolate", className)}
				ref={stageRef}
				style={{ "--late": `${landedAfter(deal)}s` } as CSSProperties}
			>
				{children}
			</div>
		</TableContext>
	);
}

/* -------------------------------- one card -------------------------------- */

/** Over the hand, as parts of the card. */
export interface CardLift {
	x: number;
	y: number;
}

/** A hovered card is lifted out of the hand, its neighbours make room. */
const HOVER_LIFT = -15;
const HOVER_PUSH = 17;

/** How card `slot` lies while the mouse is over card `hovered` (-1: none). */
export const hoverLift = (slot: number, hovered: number): CardLift =>
	hovered < 0
		? { x: 0, y: 0 }
		: {
				x: Math.sign(slot - hovered) * HOVER_PUSH,
				y: slot === hovered ? HOVER_LIFT : 0,
			};

/**
 * One card. `className` gives its box a size; the card itself moves over it.
 * Without a face there is only a back in the page.
 */
export function MovingCard({
	back,
	card: { face: known, id, zone },
	children,
	className,
	drop = 0,
	face,
	lift,
	tilt = 0,
}: Partial<FanPose> & {
	back: ReactNode;
	card: DealerCard;
	/** The name of the card for screen readers. */
	children?: ReactNode;
	className?: string;
	face: ReactNode;
	/** Only for a hand that lifts its cards. */
	lift?: CardLift | undefined;
}) {
	const { table } = useCardTable();
	const spotRef = useRef<HTMLSpanElement>(null);
	const bodyRef = useRef<HTMLSpanElement>(null);
	const turn = known === null ? FACE_DOWN : 0;
	const [values] = useState(() => newValues({ drop, tilt, turn }));
	const { opacity, rotate, scale, turn: rotateY, x, y } = values;

	useLayoutEffect(() => {
		const body = bodyRef.current;
		const spot = spotRef.current;
		if (!(body && spot)) {
			return;
		}
		const pose = { drop, tilt, turn };
		return table.hold(id, { body, pose, spot, values, zone });
	}, [drop, id, table, tilt, turn, values, zone]);

	const body = (
		<motion.span
			aria-hidden="true"
			className="absolute inset-0 block [perspective:800px]"
			data-slot="playing-card"
			ref={bodyRef}
			style={{ opacity, rotate, scale, x, y }}
		>
			<motion.span
				className="relative block size-full [transform-style:preserve-3d]"
				style={{ rotateY }}
			>
				{known === null ? null : (
					<span className="absolute inset-0 [backface-visibility:hidden]">
						{face}
					</span>
				)}
				<span className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]">
					{back}
				</span>
			</motion.span>
		</motion.span>
	);
	return (
		<span
			className={cn(
				"relative block data-moving:pointer-events-none data-moving:z-5",
				className
			)}
			ref={spotRef}
		>
			{lift ? (
				<motion.span
					animate={{ x: `${lift.x}%`, y: `${lift.y}%` }}
					className="absolute inset-0 block"
					initial={false}
					transition={HOP}
				>
					{body}
				</motion.span>
			) : (
				body
			)}
			{children}
		</span>
	);
}
