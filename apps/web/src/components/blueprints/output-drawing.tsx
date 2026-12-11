"use client";

import type { CSSProperties } from "react";

import { ItemImg } from "@/components/items/item-image";
import { itemImageUrl, qualityColor } from "@/lib/items";

import { outputPhrase, outputQuality } from "./labels";
import type { BlueprintOutput, CraftItemDef } from "./types";

export type SheetPhase = "edit" | "crafting" | "revealed";

/**
 * The output of a blueprint as a drawing: centre lines, a ring and the item
 * as an outline (a question mark for a pool). The outline fills with the
 * output's quality colour from the bottom as the slots fill; once the craft
 * is done the drawing turns over into the real item.
 */
export function OutputDrawing({
	output,
	filled,
	total,
	phase,
	result,
}: {
	output: BlueprintOutput;
	/** Slots that hold a valid item. */
	filled: number;
	total: number;
	phase: SheetPhase;
	/** The crafted item, once the server answered. */
	result?: CraftItemDef | null;
}) {
	const quality = result?.quality ?? outputQuality(output);
	const share = total > 0 ? Math.min(1, filled / total) : 0;
	const full = share >= 1 || phase !== "edit";
	const drawn = output.kind === "fixed" ? output.item : null;
	const shown = result ?? drawn;
	const label = result
		? `Result: ${result.quality} ${result.name}`
		: `Output: ${outputPhrase(output)}. ${filled} of ${total} slots filled.`;
	return (
		<div
			aria-label={label}
			className="bp-output"
			data-full={full ? "" : undefined}
			data-phase={phase}
			role="img"
			style={
				{
					"--bp-fill": full ? 1 : share,
					"--q": qualityColor(quality),
				} as CSSProperties
			}
		>
			<svg aria-hidden="true" className="bp-output-frame" viewBox="0 0 200 200">
				<path
					d="M100 2v196M2 100h196"
					opacity="0.45"
					strokeDasharray="14 4 2 4"
				/>
				<path d="M2 16V2h14M184 2h14v14M198 184v14h-14M16 198H2v-14" />
				<circle cx="100" cy="100" opacity="0.35" r="92" />
				<circle className="bp-output-ring" cx="100" cy="100" r="78" />
			</svg>
			<div className="bp-output-tank" />
			<div className="bp-output-item">
				{drawn ? (
					<span
						className="bp-outline"
						style={
							{
								"--bp-art": `url("${itemImageUrl(drawn.image)}")`,
							} as CSSProperties
						}
					>
						<span />
						<span />
					</span>
				) : (
					<>
						<span className="bp-unknown">?</span>
						<span className="bp-unknown">?</span>
					</>
				)}
				{shown && phase === "revealed" ? (
					<span className="bp-output-art" key={shown.itemId}>
						<ItemImg
							alt=""
							image={shown.image}
							priority
							quality={shown.quality}
							size={160}
						/>
					</span>
				) : null}
			</div>
		</div>
	);
}
