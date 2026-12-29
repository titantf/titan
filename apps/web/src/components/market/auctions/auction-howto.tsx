import { AUCTION_RULES } from "@hype/contracts/auction-rules";
import { BanIcon, HashIcon, Undo2Icon, ZapIcon } from "lucide-react";
import type { CSSProperties } from "react";

import {
	ExplainerFacts,
	ExplainerFigure,
	type ExplainerStep,
	ExplainerSteps,
} from "@/components/core/explainer";
import { formatCredits } from "@/lib/format";
import { qualityColor } from "@/lib/items";

import { FEE_PCT } from "./auction-copy";
import { bidTower } from "./bid-tower";
import { BidTowerFigure } from "./bid-tower-figure";
import { Panel } from "./panel";

/** The example of the bid tower: an auction that starts at $10.00. */
const EXAMPLE_START = 1000;
const LADDER = bidTower(EXAMPLE_START)
	.filter((rung) => rung.kind === "rival" || rung.kind === "you")
	.map((rung) => formatCredits(rung.amount));
const EXTENSION_MIN = AUCTION_RULES.extensionMs / 60_000;
const SELLER_PCT = 100 - FEE_PCT;
/** Width of the whole bid in the last scene. */
const BID_WIDTH = 52;

/** Each scene is drawn on this grid; the step's number sits top left. */
const SCENE = "0 0 60 48";

/** Your balance, the held part with a lock on it, and the way back. */
function HeldScene() {
	return (
		<svg aria-hidden="true" className="w-14" viewBox={SCENE}>
			{[38, 32.5, 27].map((y) => (
				<rect
					className="fill-foreground/30"
					height={5}
					key={y}
					rx={2.5}
					width={18}
					x={6}
					y={y}
				/>
			))}
			{[38, 32.5].map((y) => (
				<rect
					className="fill-brand"
					height={5}
					key={y}
					rx={2.5}
					width={18}
					x={36}
					y={y}
				/>
			))}
			<g className="text-foreground">
				<rect
					className="fill-current"
					height={6}
					rx={1.5}
					width={8}
					x={41}
					y={23}
				/>
				<path
					className="stroke-current"
					d="M42.5 23v-2a2.5 2.5 0 0 1 5 0v2"
					fill="none"
					strokeWidth={1.5}
				/>
			</g>
			{/* Outbid: the held part goes straight back. */}
			<g className="text-muted-foreground">
				<path
					className="stroke-current"
					d="M38 16C33 8 21 8 16 18"
					fill="none"
					strokeLinecap="round"
					strokeWidth={1.75}
				/>
				<path className="fill-current" d="M12.5 17h7l-3.5 5z" />
			</g>
		</svg>
	);
}

/** The time track: the closing zone, a late bid, the end moved to 5:00 after it. */
function ClosingScene() {
	return (
		<svg aria-hidden="true" className="w-14" viewBox={SCENE}>
			<rect
				className="fill-foreground/15"
				height={5}
				rx={2.5}
				width={48}
				x={4}
				y={28}
			/>
			<rect className="fill-warning/70" height={5} width={14} x={34} y={28} />
			{/* Old end, faded; new end, solid. */}
			<rect
				className="fill-foreground/30"
				height={16}
				rx={0.75}
				width={1.5}
				x={47.5}
				y={22.5}
			/>
			<rect
				className="fill-foreground"
				height={20}
				rx={1}
				width={2}
				x={53}
				y={20.5}
			/>
			<circle className="fill-brand" cx={40} cy={30.5} r={4} />
			<g className="text-muted-foreground">
				<path
					className="stroke-current"
					d="M40 19v-3h14v3"
					fill="none"
					strokeLinejoin="round"
					strokeWidth={1.25}
				/>
			</g>
			<text
				className="fill-foreground font-semibold tabular-nums"
				fontSize={8}
				textAnchor="middle"
				x={47}
				y={12}
			>
				{EXTENSION_MIN}:00
			</text>
		</svg>
	);
}

/**
 * The item goes to the winner; the bid to the seller, less a fee if any. In an
 * auction of Titan the whole bid is Titan's.
 */
function PayoutScene({ house = false }: { house?: boolean }) {
	const fee = house ? 0 : FEE_PCT;
	return (
		<svg aria-hidden="true" className="w-14" viewBox={SCENE}>
			<rect
				height={13}
				rx={3}
				style={{ fill: "color-mix(in oklab, var(--q) 30%, transparent)" }}
				width={13}
				x={20}
				y={5}
			/>
			<rect
				height={2}
				rx={1}
				style={{ fill: "var(--q)" }}
				width={9}
				x={22}
				y={5}
			/>
			<path
				className="stroke-muted-foreground"
				d="M36 11.5h6"
				strokeLinecap="round"
				strokeWidth={1.5}
			/>
			<path className="fill-muted-foreground" d="M42 8.5l4 3-4 3z" />
			<circle className="fill-brand" cx={52} cy={11.5} r={5} />
			{/* The whole bid, then the seller's part over it; a fee shows at the end. */}
			<rect
				className="fill-foreground/30"
				height={6}
				rx={3}
				width={BID_WIDTH}
				x={4}
				y={28}
			/>
			<rect
				className="fill-success"
				height={6}
				rx={3}
				width={fee > 0 ? (BID_WIDTH * SELLER_PCT) / 100 - 1.5 : BID_WIDTH}
				x={4}
				y={28}
			/>
			<text
				className="fill-success font-semibold tabular-nums"
				fontSize={8}
				x={4}
				y={44}
			>
				{house ? "Titan" : `${SELLER_PCT}%`}
			</text>
			{fee > 0 ? (
				<text
					className="fill-muted-foreground font-semibold tabular-nums"
					fontSize={8}
					textAnchor="end"
					x={56}
					y={44}
				>
					{fee}%
				</text>
			) : null}
		</svg>
	);
}

const BID_STEPS: ExplainerStep[] = [
	{
		art: <HeldScene />,
		text: "Held from your balance, and back at once if you're outbid.",
		title: "Credits held",
	},
	{
		art: <ClosingScene />,
		text: `A bid in the last ${EXTENSION_MIN} minutes sets the clock back to ${EXTENSION_MIN}:00.`,
		title: "No sniping",
	},
];

const STEPS: ExplainerStep[] = [
	...BID_STEPS,
	{
		art: <PayoutScene />,
		text: `The winner gets the item. The seller gets the ${FEE_PCT > 0 ? `bid minus ${FEE_PCT}%` : "whole bid"}.`,
		title: "It ends",
	},
];

/** The same for an auction of Titan itself (#244). */
const HOUSE_STEPS: ExplainerStep[] = [
	...BID_STEPS,
	{
		art: <PayoutScene house />,
		text: "The winner gets the item. Titan keeps the credits.",
		title: "It ends",
	},
];

const HOUSE_FACTS = [
	{ icon: HashIcon, text: "Only the winner is named, in the item's history" },
	{ icon: Undo2Icon, text: "Called off: the held bid comes back" },
];

const FACTS = [
	{ icon: ZapIcon, text: "Buyout ends it at once" },
	{ icon: Undo2Icon, text: "No bids: item returns, no fee" },
	{ icon: HashIcon, text: "Only the winner is named, in the item's history" },
	{ icon: BanIcon, text: "No bidding on your own", tone: "warning" as const },
	{
		icon: BanIcon,
		text: "No cancelling after a bid",
		tone: "warning" as const,
	},
];

/**
 * The rules of every auction as a picture, readable before a first bid: the
 * bid tower first (how bids stack), then what happens to credits, the clock
 * and the item, then the small print. `quality` colours the item in the
 * drawings like the auction on the page; `house` is an auction of Titan.
 */
export function RulesPanel({
	house = false,
	quality = "Legendary",
}: {
	house?: boolean;
	quality?: string;
}) {
	return (
		<Panel id="auction-rules" title="How auctions work">
			<div
				className="grid gap-x-6 gap-y-5 px-4 py-4 md:grid-cols-2"
				style={{ "--q": qualityColor(quality) } as CSSProperties}
			>
				<ExplainerFigure
					caption={`Each bid sits on the last and beats it by ${AUCTION_RULES.minIncrementPct}% or more. From ${formatCredits(EXAMPLE_START)}: ${LADDER.join(", ")}.`}
				>
					<BidTowerFigure quality={quality} start={EXAMPLE_START} />
				</ExplainerFigure>
				<ExplainerSteps
					className="self-center"
					steps={house ? HOUSE_STEPS : STEPS}
				/>
				<div className="md:col-span-2">
					<ExplainerFacts facts={house ? HOUSE_FACTS : FACTS} />
				</div>
			</div>
		</Panel>
	);
}
