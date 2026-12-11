import type { CSSProperties } from "react";

import { itemImageUrl, qualityColor } from "@/lib/items";

import { Box, Leader } from "./press-parts";

interface Art {
	image: string;
	name: string;
	quality: string;
}

/**
 * The example the press works through: the Refine Dust blueprint, three
 * Scrap Dust in, one Refined Dust out. Two wait in the in-tray, the third
 * lies flattened under the ram.
 */
const IN: Art = {
	image: "images/items/dust.png",
	name: "Scrap Dust",
	quality: "Common",
};
const OUT: Art = {
	image: "images/items/consumables/glowing_dust.png",
	name: "Refined Dust",
	quality: "Uncommon",
};
const IN_COUNT = 3;

/** The caption under the figure, and what a screen reader hears for it. */
export const PRESS_CAPTION = `Example: ${IN_COUNT} ${IN.name} go in, 1 ${OUT.name} comes out.`;
const PRESS_LABEL = `A crafting press. Your items, ${IN_COUNT} ${IN.name}, wait in the tray. The press destroys what goes in. The new item, 1 ${OUT.name}, comes out signed by you.`;

/** An item in the site's item frame: a quality tint and a quality rule. */
function Frame({
	art,
	x,
	y,
	size,
}: {
	art: Art;
	x: number;
	y: number;
	size: number;
}) {
	return (
		<g style={{ "--q": qualityColor(art.quality) } as CSSProperties}>
			<rect
				className="bp-press-frame"
				height={size}
				rx={3}
				width={size}
				x={x}
				y={y}
			/>
			<image
				height={size - 6}
				href={itemImageUrl(art.image)}
				width={size - 6}
				x={x + 3}
				y={y + 3}
			/>
			<rect
				className="bp-press-rule"
				height={2}
				rx={1}
				width={size}
				x={x}
				y={y + size - 2}
			/>
		</g>
	);
}

const THREADS = [4, 9, 14, 19, 24, 29, 34, 39, 44];

/** The screw, the ram block, the sleeves round the columns and the die. */
function Ram() {
	return (
		<g className="bp-press-ram">
			<rect className="pf-front" height={48} width={8} x={140} y={2} />
			{THREADS.map((t) => (
				<line className="pf-rule" key={t} x1={140} x2={148} y1={t + 3} y2={t} />
			))}
			<Box dx={5} dy={3.5} h={14} w={52} x={118} y={50} />
			<rect className="pf-front" height={11} rx={2} width={16} x={102} y={51} />
			<rect className="pf-front" height={11} rx={2} width={16} x={170} y={51} />
			<circle className="pf-dot" cx={106} cy={56.5} r={1} />
			<circle className="pf-dot" cx={182} cy={56.5} r={1} />
			<rect
				className="bp-press-die"
				height={5}
				rx={1}
				width={44}
				x={122}
				y={64}
			/>
		</g>
	);
}

/** Head beam, gearbox with vents, and the handwheel on the right. */
function Head() {
	return (
		<>
			<Box h={16} w={92} x={98} y={20} />
			<circle className="pf-bolt" cx={105} cy={28} r={2.2} />
			<circle className="pf-bolt" cx={183} cy={28} r={2.2} />
			<rect className="pf-plate" height={8} rx={1} width={28} x={130} y={24} />
			<path className="pf-rule" d="M134 26.3h20M134 28h14M134 29.7h17" />
			<Box dx={5} dy={3.5} h={13} w={32} x={128} y={5} />
			{[8.5, 11.5, 14.5].map((v) => (
				<rect
					className="pf-vent"
					height={1.2}
					key={v}
					rx={0.6}
					width={20}
					x={134}
					y={v}
				/>
			))}
			<rect className="pf-bolt" height={4} width={14} x={198} y={24} />
			<g className="bp-press-wheel">
				<circle className="pf-rim-edge" cx={214} cy={26} r={11} />
				<circle className="pf-rim" cx={214} cy={26} r={11} />
				<path className="pf-spoke" d="M203 26h22M214 15v22" />
				<circle className="pf-front" cx={214} cy={26} r={2.6} />
				<circle className="pf-top" cx={214} cy={15} r={2.2} />
			</g>
		</>
	);
}

/** The new item's tag: a card on a string, three rules for the print. */
function Tag() {
	return (
		<>
			<line className="pf-rule" x1={252} x2={256.1} y1={74} y2={68.2} />
			<g transform="translate(254 62) rotate(14)">
				<rect className="pf-tag" height={11} rx={2} width={18} />
				<circle className="pf-dot" cx={3.5} cy={5.5} r={1.2} />
				<path className="pf-rule" d="M7 3.5h8M7 5.5h6M7 7.5h7" />
			</g>
		</>
	);
}

/**
 * How a craft works, as a machine with its parts labelled: the picked items
 * wait in the in-tray, the press comes down on them (they are destroyed),
 * and the new item lands on the out-tray with a tag that says who made it.
 * The die is the one part in the player's accent. On a pointer that can
 * hover, the ram makes one stroke; under reduced motion it stays still.
 * Place it in `ExplainerFigure` with `PRESS_CAPTION`. Styles:
 * blueprints-press.css.
 */
export function CraftingPress() {
	return (
		<svg
			aria-label={PRESS_LABEL}
			className="bp-press block h-auto w-full max-w-sm"
			role="img"
			viewBox="0 -34 288 182"
		>
			{/* the bench */}
			<Box h={12} w={268} x={10} y={128} />
			<line className="pf-rule" x1={10} x2={278} y1={134} y2={134} />
			<rect className="pf-bolt" height={6} rx={1} width={14} x={22} y={140} />
			<rect className="pf-bolt" height={6} rx={1} width={14} x={252} y={140} />
			{/* the in-tray and the items waiting */}
			<Box dx={6} dy={4} h={14} w={82} x={18} y={114} />
			<line className="pf-rule" x1={18} x2={100} y1={118} y2={118} />
			<Frame art={IN} size={24} x={32} y={88} />
			<Frame art={IN} size={24} x={64} y={88} />
			{/* the press: base, die block, columns */}
			<Box h={12} w={88} x={100} y={116} />
			<circle className="pf-dot" cx={105} cy={122} r={1} />
			<circle className="pf-dot" cx={183} cy={122} r={1} />
			<Box dx={4} dy={2.5} h={7} w={40} x={124} y={106} />
			<rect className="pf-front" height={79} width={8} x={106} y={34} />
			<rect className="pf-front" height={79} width={8} x={174} y={34} />
			<line className="pf-hl" x1={108.5} x2={108.5} y1={36} y2={111} />
			<line className="pf-hl" x1={176.5} x2={176.5} y1={36} y2={111} />
			{/* the item under the ram: flattened, struck out */}
			<image
				className="bp-press-crushed"
				height={9}
				href={itemImageUrl(IN.image)}
				preserveAspectRatio="none"
				width={28}
				x={130}
				y={96}
			/>
			<line className="bp-press-strike" x1={131} x2={157} y1={104} y2={97} />
			<Ram />
			<Head />
			{/* the out-tray, the new item and its tag */}
			<Box h={18} w={64} x={204} y={110} />
			<line className="pf-rule" x1={204} x2={268} y1={114} y2={114} />
			<Frame art={OUT} size={34} x={219} y={73} />
			<Tag />
			{/* the labels, each on a leader to its part */}
			<Leader
				from={[146, 3]}
				note="destroys what goes in"
				title="Press"
				to={[146, -4]}
			/>
			<Leader
				from={[44, 88]}
				note={`${IN_COUNT} ${IN.name}`}
				title="Your items"
				to={[44, 66]}
			/>
			<Leader
				from={[236, 73]}
				note="signed by you"
				title="New item"
				to={[236, 63]}
				x={246}
			/>
		</svg>
	);
}
