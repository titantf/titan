"use client";

// The item preview card, drawn like TF2's in-game item tooltip: a larger
// render, the name in its quality colour, the level and type line, the
// attributes in TF2's colours (blue does, red harms, grey tells), the item's
// own description, and how it looks or sounds in game. Fields the place
// showing the item did not have are read from the item catalog.
import type { ItemDef } from "@hype/contracts/inventory";
import { DEFAULT_ASSET_BASE, iconUrl } from "@hype/tf-stage";
import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";

import { ColouredText, plainText } from "@/components/name-tags/coloured-text";
import { api } from "@/lib/api-client";
import { itemSound } from "@/lib/item-sounds";
import { effectItemOf } from "../effect-art";
import { EffectPreview } from "../effect-preview";
import { ItemImg } from "../item-image";
import { ChatPreview, isChatItem } from "./chat-preview";
import {
	mergeCatalog,
	needsCatalog,
	type PreviewItem,
	previewDescription,
	previewKindLine,
	previewLines,
	previewNameColor,
	previewTitle,
} from "./preview-data";
import { SoundPreview } from "./sound-preview";

/** Query key of one catalog item (GET /api/inventory/catalog/:id). */
export const catalogItemKey = (itemId: string) =>
	["inventory", "catalog", itemId] as const;

function useCatalogFill(item: PreviewItem): PreviewItem {
	const itemId = item.itemId ?? "";
	const { data } = useQuery({
		enabled: needsCatalog(item),
		queryFn: () =>
			api
				.get<{ item: ItemDef }>(
					`/api/inventory/catalog/${encodeURIComponent(itemId)}`
				)
				.then((res) => res.item),
		queryKey: catalogItemKey(itemId),
		staleTime: 10 * 60_000,
	});
	return mergeCatalog(item, data);
}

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
			color={item.color}
			effect={item.type ? { fn: item.function, type: item.type } : undefined}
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

/** How the item looks or sounds in game, when it is that kind of item. */
export function ItemInGame({
	item,
	accent,
}: {
	item: PreviewItem;
	accent: string;
}) {
	const sound = itemSound(item.type, item.function);
	if (sound) {
		return (
			<SoundPreview accent={accent} name={plainText(item.name)} sound={sound} />
		);
	}
	const chat = {
		function: item.function,
		name: item.name,
		type: item.type,
	};
	if (isChatItem(chat)) {
		return <ChatPreview item={chat} />;
	}
	const effect = { fn: item.function, type: item.type };
	if (effectItemOf(effect)) {
		return <EffectPreview item={effect} />;
	}
	return null;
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
							{line.swatch ? (
								<span
									aria-hidden
									className="item-tip-swatch"
									style={{ backgroundColor: line.swatch }}
								/>
							) : null}
							<LineText text={line.text} />
						</li>
					))}
				</ul>
			) : null}
			{description ? <p className="item-tip-desc">{description}</p> : null}
			{item.extra ? <div className="item-tip-extra">{item.extra}</div> : null}
			<div className="item-tip-game empty:hidden">
				<ItemInGame accent={color} item={item} />
			</div>
		</div>
	);
}
