import { BanIcon, HashIcon, Undo2Icon, ZapIcon } from "lucide-react";
import type { CSSProperties } from "react";
import type { ExplainerStep } from "@/components/core/explainer";
import {
	ExplainerFacts,
	ExplainerFigure,
	ExplainerSteps,
} from "@/components/core/explainer";
import { itemFrame } from "@/components/items/item-image";
import { formatCredits } from "@/lib/format";

import { AUCTION_RULES } from "./auction-rules";
import { bidTower } from "./bid-tower";
import { BidTowerFigure } from "./bid-tower-figure";
import { Panel } from "./panel";

/** The example of the bid tower: an auction that starts at $10.00. */
const EXAMPLE_START = 1000;
const LADDER = bidTower(EXAMPLE_START)
	.filter((rung) => rung.kind === "rival" || rung.kind === "you")
	.map((rung) => formatCredits(rung.amount));
const EXTENSION_MIN = AUCTION_RULES.extensionMs / 60_000;
const SELLER_PCT = 100 - AUCTION_RULES.feePct;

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

/** The item goes to the winner; the bid splits into payout and fee. */
function PayoutScene() {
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
			{/* The whole bid, then the seller's part over it; the fee shows at the end. */}
			<rect
				className="fill-foreground/30"
				height={6}
				rx={3}
				width={52}
				x={4}
				y={28}
			/>
			<rect
				className="fill-success"
				height={6}
				rx={3}
				width={(52 * SELLER_PCT) / 100 - 1.5}
				x={4}
				y={28}
			/>
			<text
				className="fill-success font-semibold tabular-nums"
				fontSize={8}
				x={4}
				y={44}
			>
				{SELLER_PCT}%
			</text>
			<text
				className="fill-muted-foreground font-semibold tabular-nums"
				fontSize={8}
				textAnchor="end"
				x={56}
				y={44}
			>
				{AUCTION_RULES.feePct}%
			</text>
		</svg>
	);
}

const STEPS: ExplainerStep[] = [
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
	{
		art: <PayoutScene />,
		text: `The winner gets the item. The seller gets the bid minus ${AUCTION_RULES.feePct}%.`,
		title: "It ends",
	},
];

const FACTS = [
	{ icon: ZapIcon, text: "Buyout ends it at once" },
	{ icon: Undo2Icon, text: "No bids: item returns, no fee" },
	{ icon: HashIcon, text: "Bidders are numbers, not names" },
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
 * drawings like the auction on the page.
 */
export function RulesPanel({ quality = "Legendary" }: { quality?: string }) {
	return (
		<Panel id="auction-rules" title="How auctions work">
			<div
				className="grid gap-x-6 gap-y-5 px-4 py-4 md:grid-cols-2"
				style={itemFrame(quality).style as CSSProperties}
			>
				<ExplainerFigure
					caption={`Each bid sits on the last and beats it by ${AUCTION_RULES.minIncrementPct}% or more. From ${formatCredits(EXAMPLE_START)}: ${LADDER.join(", ")}.`}
				>
					<BidTowerFigure quality={quality} start={EXAMPLE_START} />
				</ExplainerFigure>
				<ExplainerSteps className="self-center" steps={STEPS} />
				<div className="md:col-span-2">
					<ExplainerFacts facts={FACTS} />
				</div>
			</div>
		</Panel>
	);
}
