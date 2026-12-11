"use client";

import type { DesignerKind } from "@hype/contracts/workshop-designer";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { GeneratedItemArt } from "@/components/items/generated-art";
import { itemFrame, QualityDot } from "@/components/items/item-image";
import { qualityColor } from "@/lib/items";
import { readableColor } from "@/lib/name-color";

import { RARITIES } from "../types";

/**
 * The item as it will sit in a backpack: the quality frame, the art the
 * site draws for this kind of item (from its own name and colours), its
 * name and kind.
 */
export function DesignItemCard({
	artColor,
	className,
	kind,
	name,
	quality,
}: {
	/** One hex, or `red,blu` for a Name Dye. */
	artColor: string;
	className?: string;
	kind: DesignerKind;
	name: string;
	quality: string;
}) {
	const shown = name || kind.label;
	return (
		<div
			className={cn(
				"item-frame bg-card flex w-full max-w-56 flex-col gap-2 rounded-xl p-3",
				className
			)}
			{...itemFrame(quality)}
		>
			<div className="mx-auto aspect-square w-full max-w-40">
				<GeneratedItemArt
					color={artColor}
					kind={kind.art}
					name={shown}
					qualityColor={qualityColor(quality)}
				/>
			</div>
			<div className="min-w-0 space-y-0.5">
				<p
					className="truncate text-sm font-semibold"
					style={{ color: readableColor(qualityHex(quality)) }}
				>
					{shown}
				</p>
				<p className="text-muted-foreground flex items-center gap-1.5 text-xs">
					<QualityDot quality={quality} />
					{quality} {kind.label}
				</p>
			</div>
		</div>
	);
}

const RGB = /rgb\((?<red>\d+) (?<green>\d+) (?<blue>\d+)\)/u;

/** `QUALITY_RGB` ("rgb(126 126 126)") as `#rrggbb`, for `readableColor`. */
function qualityHex(quality: string): string | null {
	const match = RGB.exec(qualityColor(quality));
	if (!match) {
		return null;
	}
	return `#${match
		.slice(1, 4)
		.map((part) => Number(part).toString(16).padStart(2, "0"))
		.join("")}`;
}

/** The item's quality: the ten the workshop offers, in their real colours. */
export function QualityPicker({
	onChange,
	value,
}: {
	onChange: (quality: string) => void;
	value: string;
}) {
	return (
		<fieldset className="grid gap-2">
			<legend className="mb-2 text-sm font-medium">Quality</legend>
			<div className="flex flex-wrap gap-1.5">
				{RARITIES.map((quality) => (
					<button
						aria-pressed={quality === value}
						className={cn(
							"focus-visible:ring-ring flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm outline-none focus-visible:ring-3",
							quality === value
								? "bg-tint-strong font-medium"
								: "bg-tint text-muted-foreground hover:bg-tint-strong"
						)}
						key={quality}
						onClick={() => onChange(quality)}
						type="button"
					>
						<QualityDot quality={quality} />
						{quality}
						{quality === value ? (
							<CheckIcon aria-hidden className="size-3.5" />
						) : null}
					</button>
				))}
			</div>
		</fieldset>
	);
}
