import type { CSSProperties } from "react";

import { ItemImg, itemFrame } from "@/components/items/item-image";

/**
 * The small scenes of "How crafting works", one per step, each about
 * 4.5rem square (ExplainerSteps draws the tile). They follow one example
 * through the steps: three Uncommon trails go in, a Rare trail comes out
 * (Combine Uncommons). Decorative: the step text says it in words.
 */
const PICKED = [
	"images/items/trails/donuts.png",
	"images/items/trails/beermug.png",
	"images/items/trails/christlights.png",
] as const;
const PICKED_QUALITY = "Uncommon";
const MADE = "images/items/trails/colorbolt.png";
const MADE_QUALITY = "Rare";

/** An item in the site's item frame, at a scene's size. */
function Thumb({
	image,
	quality,
	className,
}: {
	image: string;
	quality: string;
	className: string;
}) {
	return (
		<span
			className={`bp-thumb item-frame flex shrink-0 items-center justify-center ${className}`}
			{...itemFrame(quality)}
		>
			<ItemImg alt="" image={image} size={36} />
		</span>
	);
}

/** Step 1: four slots, three filled by hand or by Fill for me, one to go. */
export function FillScene() {
	return (
		<div className="ml-4 grid grid-cols-2 gap-1 pt-3">
			{PICKED.map((image) => (
				<Thumb
					className="size-[1.375rem] p-0.5"
					image={image}
					key={image}
					quality={PICKED_QUALITY}
				/>
			))}
			<span
				className="bp-scene-empty size-[1.375rem]"
				style={itemFrame(PICKED_QUALITY).style}
			/>
		</div>
	);
}

const BARS = ["72%", "54%", "63%"];

/** Step 2: the confirm step, every item by name, and the red button. */
export function ListScene() {
	return (
		<div className="mt-2 ml-3 w-11 space-y-[3px] rounded-md bg-card p-1 pt-1.5">
			{PICKED.map((image, i) => (
				<span className="flex items-center gap-1" key={image}>
					<Thumb
						className="size-2.5 p-px"
						image={image}
						quality={PICKED_QUALITY}
					/>
					<span
						className="h-1 rounded-full bg-foreground/25"
						style={{ width: BARS[i] }}
					/>
				</span>
			))}
			<span className="mt-1 block h-2 rounded-sm bg-destructive" />
		</div>
	);
}

/** Step 3: the inputs struck out, the drafting arrow, the new item. */
export function CraftScene() {
	return (
		<div className="bp bp-scene flex items-center gap-1 pt-2">
			<span className="flex flex-col gap-1">
				{PICKED.slice(0, 2).map((image, i) => (
					<span
						className="bp-strike relative"
						key={image}
						style={{ "--bp-delay": `${i * 120}ms` } as CSSProperties}
					>
						<Thumb
							className="bp-scene-gone size-4 p-px"
							image={image}
							quality={PICKED_QUALITY}
						/>
					</span>
				))}
			</span>
			<span className="bp-arrow w-3.5">
				<svg aria-hidden="true" viewBox="0 0 10 8">
					<path d="M0 0 10 4 0 8z" />
				</svg>
			</span>
			<Thumb className="size-6 p-0.5" image={MADE} quality={MADE_QUALITY} />
		</div>
	);
}

/** Step 4: the new item with its tag, the same tag as on the press. */
export function SignedScene() {
	return (
		<div className="relative pt-2">
			<Thumb className="size-9 p-1" image={MADE} quality={MADE_QUALITY} />
			<svg
				aria-hidden="true"
				className="bp-scene-tag absolute -right-3.5 bottom-0 w-5 -rotate-12"
				viewBox="0 0 20 13"
			>
				<rect height={12} rx={2.5} width={19} x={0.5} y={0.5} />
				<circle cx={4} cy={6.5} r={1.3} />
				<path d="M8 4.5h8M8 6.5h6M8 8.5h7" />
			</svg>
		</div>
	);
}
