import { splitColourCodes } from "@hype/contracts/colour-codes";
import type { CSSProperties } from "react";

import { Credits } from "@/components/core/num";
import { normalizeQuality, qualityColor } from "@/lib/items";

import { stripColorCodes } from "./shared";

/**
 * Item card in the quality frame, with name, image, description and price:
 * weapons and items made elsewhere. (Items made in the Item Designer draw
 * their own card and preview: ./designer.) The frame uses the site's
 * quality colours (`QUALITY_RGB`), like every other item on the site.
 */
export function ItemPreviewCard({
	name,
	rarity,
	image,
	description,
	price,
	caption,
}: {
	name: string;
	rarity: string;
	image: string;
	description?: string;
	price?: number;
	caption?: string;
}) {
	const display = stripColorCodes(name).slice(0, 40) || "Unnamed";
	const quality = normalizeQuality(rarity);
	return (
		<div
			className="item-frame w-full max-w-64 space-y-2 rounded-xl bg-card p-3"
			data-quality={(quality ?? "Common").toLowerCase()}
			style={{ "--q": qualityColor(rarity) } as CSSProperties}
		>
			<div className="flex aspect-square items-center justify-center rounded-lg">
				{image ? (
					// biome-ignore lint/performance/noImgElement: arbitrary user-provided image hosts
					<img
						alt=""
						className="max-h-full max-w-full object-contain"
						height={256}
						src={image}
						width={256}
					/>
				) : (
					<span className="text-muted-foreground text-xs">No image</span>
				)}
			</div>
			<p className="truncate font-semibold text-sm">{display}</p>
			<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
				<span
					aria-hidden
					className="inline-block size-2 shrink-0 rounded-full"
					style={{ backgroundColor: qualityColor(rarity) }}
				/>
				{[quality, caption].filter(Boolean).join(", ") || "No quality set"}
			</p>
			{description ? <p className="text-xs">{description}</p> : null}
			{price === undefined ? null : (
				<div className="rounded-md bg-tint px-2 py-1 text-center text-xs tabular-nums">
					<Credits cents={price} />
				</div>
			)}
		</div>
	);
}

/** Chat preview of a coloured name tag (legacy dustbowl background card). */
export function NameTagPreview({
	name,
	prefixColor,
	playerName = "Player",
}: {
	name: string;
	prefixColor: string;
	playerName?: string;
}) {
	return (
		<div className="rounded-lg bg-black/90 p-3 text-sm text-white">
			{splitColourCodes(name, prefixColor).map((seg, i) => (
				<span
					// biome-ignore lint/suspicious/noArrayIndexKey: derived positional segments
					key={i}
					style={seg.color ? { color: `#${seg.color}` } : undefined}
				>
					{seg.text}
				</span>
			))}{" "}
			<span className="text-[#99ccff]">{playerName}</span>
			<span>: hello!</span>
		</div>
	);
}

/** BLU / RED team name dye preview. */
export function NameDyePreview({ blu, red }: { blu: string; red: string }) {
	return (
		<div className="grid grid-cols-2 gap-2 rounded-lg bg-black/90 p-3 text-sm">
			<span style={{ color: `#${blu}` }}>BLU Player</span>
			<span style={{ color: `#${red}` }}>RED Player</span>
		</div>
	);
}

/** A chat line in a chat colour. */
export function ChatDyePreview({ color }: { color: string }) {
	return (
		<div className="rounded-lg bg-black/90 p-3 text-sm text-white">
			<span className="text-[#99ccff]">Player</span>:{" "}
			<span style={{ color: `#${color}` }}>this is my chat colour</span>
		</div>
	);
}
