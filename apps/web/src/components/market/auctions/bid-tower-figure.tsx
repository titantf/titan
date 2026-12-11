import type { CSSProperties } from "react";

import { itemFrame } from "@/components/items/item-image";

import { AUCTION_RULES } from "./auction-rules";
import type { TowerBlock, TowerRung } from "./bid-tower";
import { bidTower, towerBlocks, towerLabel, towerSummary } from "./bid-tower";

/** Rivals in the TF2 team colours of the site (RED, YLW, GRN). */
const RIVAL_FILLS = ["fill-chart-2", "fill-chart-3", "fill-chart-4"];

/** Labels start here, right of the tower. */
const LABEL_X = 170;

function Block({ block, rung }: { block: TowerBlock; rung: TowerRung }) {
	const { x, y, width, height } = block;
	if (rung.kind === "start") {
		// The item's own quality colour, with the frame's quality rule on top.
		return (
			<g>
				<rect
					height={height}
					rx={6}
					style={{ fill: "color-mix(in oklab, var(--q) 26%, transparent)" }}
					width={width}
					x={x}
					y={y}
				/>
				<rect
					height={3}
					rx={1.5}
					style={{ fill: "var(--q)" }}
					width={width - 12}
					x={x + 6}
					y={y}
				/>
			</g>
		);
	}
	if (rung.kind === "next") {
		return (
			<g className="text-muted-foreground">
				<rect
					className="fill-foreground/8"
					height={height}
					rx={5}
					width={width}
					x={x}
					y={y}
				/>
				<path
					className="stroke-current"
					d={`M${x + width / 2 - 5} ${y + height / 2}h10M${x + width / 2} ${y + height / 2 - 5}v10`}
					strokeLinecap="round"
					strokeWidth={2}
				/>
			</g>
		);
	}
	if (rung.kind === "you") {
		return (
			<g className="bid-tower-drop">
				<rect
					className="fill-brand"
					height={height}
					rx={5}
					width={width}
					x={x}
					y={y}
				/>
				<text
					className="fill-brand-foreground font-display font-extrabold uppercase"
					fontSize={13}
					textAnchor="middle"
					x={x + width / 2}
					y={y + height / 2 + 4.5}
				>
					You
				</text>
			</g>
		);
	}
	const fill = RIVAL_FILLS[((rung.bidder ?? 2) - 2) % RIVAL_FILLS.length];
	return (
		<rect className={fill} height={height} rx={5} width={width} x={x} y={y} />
	);
}

/** "+5%" beside your block: every block is one smallest step up. */
function StepMark({ block }: { block: TowerBlock }) {
	const x = block.x - 8;
	return (
		<g className="text-muted-foreground">
			<path
				className="stroke-current"
				d={`M${x + 4} ${block.y + 1}h-4v${block.height - 2}h4`}
				fill="none"
				strokeLinejoin="round"
				strokeWidth={1.5}
			/>
			<text
				className="fill-foreground font-semibold tabular-nums"
				fontSize={11}
				textAnchor="end"
				x={x - 4}
				y={block.y + block.height / 2}
			>
				+{AUCTION_RULES.minIncrementPct}%
			</text>
			<text
				className="fill-current"
				fontSize={9.5}
				textAnchor="end"
				x={x - 4}
				y={block.y + block.height / 2 + 11}
			>
				at least
			</text>
		</g>
	);
}

/**
 * The bid tower: an example auction drawn as blocks stacked on the item,
 * each bid one smallest step above the last, rivals in the team colours, your
 * leading bid in your accent on top and the next bid as an empty block. Every
 * part is labelled in the drawing (the Anatomy way: labelled parts, a leader
 * line to each). Your block drops onto the tower once; static under reduced
 * motion. Styles: auctions.css.
 */
export function BidTowerFigure({
	start = 1000,
	quality = "Legendary",
}: {
	/** The example's start price, cents. */
	start?: number;
	/** Quality colour of the base: the item on auction. */
	quality?: string;
}) {
	const rungs = bidTower(start);
	const blocks = towerBlocks(rungs.length);
	const yours = blocks[rungs.findIndex((r) => r.kind === "you")];
	const top = blocks.at(-1)?.y ?? 0;
	const viewTop = Math.max(0, top - 8);
	return (
		<svg
			aria-label={towerSummary(rungs)}
			className="block h-auto w-full max-w-sm"
			role="img"
			style={itemFrame(quality).style as CSSProperties}
			viewBox={`0 ${viewTop} 330 ${184 - viewTop}`}
		>
			{rungs.map((rung, i) => {
				const block = blocks[i];
				if (!block) {
					return null;
				}
				const { title, note } = towerLabel(rung);
				const strong = rung.kind === "you";
				return (
					<g key={rung.kind + String(rung.amount)}>
						<Block block={block} rung={rung} />
						{/* Leader line from the block to its label. */}
						<g className="text-muted-foreground">
							<circle
								className="fill-current"
								cx={block.tipX + 4}
								cy={block.tipY}
								r={2}
							/>
							<path
								className="stroke-current"
								d={`M${block.tipX + 4} ${block.tipY}H${LABEL_X - 6}`}
								strokeOpacity={0.5}
								strokeWidth={1}
							/>
						</g>
						<text
							className={
								strong
									? "fill-brand-text font-semibold tabular-nums"
									: "fill-foreground font-semibold tabular-nums"
							}
							fontSize={12.5}
							x={LABEL_X}
							y={block.tipY - 1}
						>
							{title}
						</text>
						<text
							className="fill-muted-foreground tabular-nums"
							fontSize={11}
							x={LABEL_X}
							y={block.tipY + 12}
						>
							{note}
						</text>
					</g>
				);
			})}
			{yours ? <StepMark block={yours} /> : null}
		</svg>
	);
}
