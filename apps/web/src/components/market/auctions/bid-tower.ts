// The "bid tower" of the auction explainer as pure numbers: an example
// auction where every bid sits on the one before and beats it by the
// smallest step the rules allow, then the shape of each block in the SVG.
import { formatCredits } from "@/lib/format";

import { minIncrement } from "./auction-rules";

export type RungKind = "next" | "rival" | "start" | "you";

export interface TowerRung {
	/** Cents. For "next", the lowest bid the auction takes now. */
	amount: number;
	/** Bidder number of a rival, else null. */
	bidder: number | null;
	kind: RungKind;
}

/** The step every new bid has to clear, on top of `bid`. */
export const nextRung = (bid: number): number => bid + minIncrement(bid);

/**
 * Bottom to top: the start price, `rivals` bids by Bidder 2, 3, ..., the
 * viewer's leading bid, and the next bid anyone has to beat it with.
 */
export function bidTower(start: number, rivals = 2): TowerRung[] {
	const rungs: TowerRung[] = [{ amount: start, bidder: null, kind: "start" }];
	let bid = start;
	for (let i = 0; i < rivals; i += 1) {
		bid = nextRung(bid);
		rungs.push({ amount: bid, bidder: i + 2, kind: "rival" });
	}
	bid = nextRung(bid);
	rungs.push({ amount: bid, bidder: null, kind: "you" });
	rungs.push({ amount: nextRung(bid), bidder: null, kind: "next" });
	return rungs;
}

/** The label beside a block: a short title and one line under it. */
export function towerLabel(rung: TowerRung): { note: string; title: string } {
	const amount = formatCredits(rung.amount);
	switch (rung.kind) {
		case "start":
			return { note: amount, title: "Start price" };
		case "rival":
			return {
				note: "Outbid, got it back",
				title: `Bidder ${rung.bidder}, ${amount}`,
			};
		case "you":
			return { note: "Held from your balance", title: `You lead, ${amount}` };
		default:
			return { note: `${amount} or more`, title: "Next bid" };
	}
}

/** Every label in order, bottom to top: the drawing for a screen reader. */
export const towerSummary = (rungs: TowerRung[]): string =>
	rungs
		.map((rung) => {
			const { title, note } = towerLabel(rung);
			return `${title}: ${note}.`;
		})
		.join(" ");

export interface TowerBlock {
	height: number;
	/** Where its label's leader line starts (right edge, middle). */
	tipX: number;
	tipY: number;
	width: number;
	x: number;
	y: number;
}

export const TOWER = {
	/** Narrowing per block on each side, so it reads as a tower. */
	inset: 5,
	baseWidth: 104,
	blockHeight: 26,
	gap: 3,
	/** Centre line of the tower in the SVG. */
	centreX: 92,
	/** Bottom of the base block. */
	floorY: 176,
	baseHeight: 30,
} as const;

/** Blocks of the drawing, bottom to top, in SVG units. */
export function towerBlocks(count: number): TowerBlock[] {
	const blocks: TowerBlock[] = [];
	let bottom: number = TOWER.floorY;
	for (let i = 0; i < count; i += 1) {
		const height = i === 0 ? TOWER.baseHeight : TOWER.blockHeight;
		const width = TOWER.baseWidth - 2 * TOWER.inset * i;
		const x = TOWER.centreX - width / 2;
		const y = bottom - height;
		blocks.push({
			height,
			tipX: x + width,
			tipY: y + height / 2,
			width,
			x,
			y,
		});
		bottom = y - TOWER.gap;
	}
	return blocks;
}
