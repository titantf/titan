"use client";

// The item preview card, drawn like TF2's in-game item tooltip: a larger
// render, the name in its quality colour, the level and type line, the
// attributes in TF2's colours (blue does, red harms, grey tells), the item's
// own description, and how it looks or sounds in game (the compact
// ItemPreview, the same choice as the dialogs make). Fields the place
// showing the item did not have are read from the item catalog.
import { catalogHref } from "@hype/contracts/item-catalog";
import { DEFAULT_ASSET_BASE, iconUrl } from "@hype/tf-stage";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";

import { ColouredText, plainText } from "@/components/name-tags/coloured-text";
import { GiftGlyph } from "../gift-badge";
import { ItemHistoryLink } from "../history/history-link";
import { ItemImg } from "../item-image";
import { WeaponWearLine } from "../weapon-wear";
import { ItemPreview } from "./item-preview";
import {
	type PreviewItem,
	previewDescription,
	previewKindLine,
	previewLines,
	previewNameColor,
	previewTitle,
} from "./preview-data";
import { useCatalogFill } from "./use-item-preview";

function Render({ item }: { item: PreviewItem }) {
	if (item.tf2) {
		return (
			// biome-ignore lint/performance/noImgElement: TF2 icons are static files from /assets (no next/image loader)
			<img
				alt=""
				className="size-full object-contain"
				decoding="async"
				height={160}
				src={iconUrl(DEFAULT_ASSET_BASE, item.tf2.icon)}
				width={160}
			/>
		);
	}
	return (
		<ItemImg
			alt={plainText(item.name)}
			color={item.paint ? null : item.color}
			effect={
				item.type
					? {
							fn: item.paint?.spec ?? item.function,
							head: item.head,
							type: item.type,
						}
					: undefined
			}
			image={item.image}
			preview={false}
			quality={item.quality}
			size={160}
		/>
	);
}

const HEX_AT_END = /^(.*?)(#[0-9A-F]{6})$/;

/**
 * A line's text. A colour code at its end is set in the site's font: the
 * game's font draws "#" too small to read.
 */
function LineText({ text }: { text: string }) {
	const hex = HEX_AT_END.exec(text);
	if (!hex) {
		return text;
	}
	return (
		<span>
			{hex[1]}
			<span className="item-tip-hex">{hex[2]}</span>
		</span>
	);
}

export function ItemPreviewCard({ item: given }: { item: PreviewItem }) {
	const item = useCatalogFill(given);
	const color = previewNameColor(item);
	const kind = previewKindLine(item);
	const lines = previewLines(item);
	const description = previewDescription(item);
	return (
		<div className="item-tip" style={{ "--q": color } as CSSProperties}>
			<div aria-hidden className="item-tip-art">
				<Render item={item} />
			</div>
			<p className="item-tip-name" style={{ color }}>
				<ColouredText text={previewTitle(item)} />
			</p>
			{kind ? <p className="item-tip-kind">{kind}</p> : null}
			{lines.length > 0 ? (
				<ul className="item-tip-lines">
					{lines.map((line) => (
						<li data-tone={line.tone} key={line.text}>
							{line.icon === "gift" ? (
								<GiftGlyph className="translate-y-px" />
							) : null}
							{line.swatch ? (
								<span
									aria-hidden
									className="item-tip-swatch"
									style={{ background: line.swatch }}
								/>
							) : null}
							<LineText text={line.text} />
						</li>
					))}
				</ul>
			) : null}
			<WeaponWearLine
				className="mx-auto mt-2.5 w-48 text-[13px] leading-tight"
				wear={item.wear}
			/>
			{description ? <p className="item-tip-desc">{description}</p> : null}
			{item.extra ? <div className="item-tip-extra">{item.extra}</div> : null}
			<div className="item-tip-game empty:hidden">
				<ItemPreview accent={color} compact item={item} />
			</div>
			{/* This copy's own page (#1402); nothing without a serial. */}
			<ItemHistoryLink
				className="item-tip-extra mx-auto flex w-fit py-1 text-[#ebe2ca] text-xs"
				serial={item.serial}
			/>
			{item.itemId && !item.tf2 ? (
				// The item's public page: every way to get it (#1078).
				<Link
					className="item-tip-extra block underline-offset-4 hover:underline"
					href={catalogHref({ id: item.itemId, name: item.name }) as Route}
				>
					See it in the Item Catalog
				</Link>
			) : null}
		</div>
	);
}
