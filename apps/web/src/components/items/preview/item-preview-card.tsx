"use client";

// The item preview card, drawn like TF2's in-game item tooltip: a larger
// render, the name in its quality colour, the level and type line, the
// attributes in TF2's colours (blue does, red harms, grey tells), the item's
// own description, and how it looks or sounds in game (the compact
// ItemPreview, the same choice as the dialogs make). Fields the place
// showing the item did not have are read from the item catalog.
import type { ItemPlaces } from "@hype/contracts/item-places";
import { quoted } from "@hype/contracts/item-tags";
import { isBrokenWear } from "@hype/contracts/weapon-wear";
import { BookCheckIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { withCurrency } from "@/components/core/currency-amount";
import { BrokenMark, brokenArt } from "@/components/items/broken-mark";
import { ShinyMark } from "@/components/items/shiny-mark";
import { ColouredText, plainText } from "@/components/name-tags/coloured-text";
import { petEffectView } from "@/components/pets/pet-model";
import { LazyPetStatBars } from "@/components/pets/pet-stat-bars-lazy";
import { WishButton } from "@/components/wishlist/wish-button";
import { GiftGlyph } from "../gift-badge";
import { InsideRow } from "../inside-row";
import { ItemInspectButton } from "../inspect/item-inspect-button";
import {
	ItemDetailsBlock,
	useItemDetails,
	WeaponStats,
	WeaponStatsLoading,
} from "../item-details";
import { itemFrame } from "../item-image";
import { PreviewNumbers } from "../item-numbers";
import { ItemPlaceLinks } from "../places/item-place-links";
import { useItemPlaces } from "../places/use-item-places";
import { UnusualBehind, unusualCopiesText } from "../unusual-look";
import { HowToGetLine } from "../ways/how-to-get-line";
import { CardStage } from "./exotic-robot";
import { ItemPreview } from "./item-preview";
import {
	type PreviewItem,
	previewDescription,
	previewKindLine,
	previewLines,
	previewNameColor,
	previewNameInk,
	previewTitle,
} from "./preview-data";
import { PreviewPicture } from "./preview-picture";
import { useCardWait } from "./use-card-font";
import { useCatalogFill } from "./use-item-preview";

const HEX_CODES = /(#[0-9A-F]{6})/;

/**
 * A line's text. Its colour codes are set in the site's font: the game's font
 * draws "#" too small to read.
 */
function LineText({ text }: { text: string }) {
	// Split with its group kept: every second part is a colour code.
	const parts = text.split(HEX_CODES);
	if (parts.length === 1) {
		return withCurrency(text);
	}
	return (
		<span>
			{parts.map((part, i) =>
				i % 2 === 1 ? (
					<span className="item-tip-hex" key={part}>
						{part}
					</span>
				) : (
					part
				)
			)}
		</span>
	);
}

/** "Taunt · In your book" (#1619): both on the line under the name. */
function KindLine({ inBook, kind }: { inBook: boolean; kind: string | null }) {
	if (!(kind || inBook)) {
		return null;
	}
	return (
		<p className="item-tip-kind">
			{kind}
			{inBook ? (
				<span className="whitespace-nowrap text-[#ebe2ca]">
					{kind ? " · " : null}
					<BookCheckIcon aria-hidden className="mr-1 inline size-3.5" />
					In your book
				</span>
			) : null}
		</p>
	);
}

/** The picture at the top, cracked and with its label when the copy is broken (#1599). */
function CardPicture({
	details,
	item,
	unusual,
}: {
	details: ReturnType<typeof useItemDetails>["details"];
	item: PreviewItem;
	unusual: ReturnType<typeof itemFrame>["data-unusual"];
}) {
	const wear = item.wear ?? details?.wear;
	const broken = isBrokenWear(wear);
	return (
		// A broken Exotic weapon keeps its cracked picture: no robot over it.
		<CardStage item={item} weapon={broken ? null : details?.weapon}>
			<div aria-hidden className="item-tip-art relative" data-unusual={unusual}>
				<UnusualBehind unusual={petEffectView(item.pet, item.unusual)} />
				<PreviewPicture className={brokenArt(wear)} item={item} />
				{broken ? <BrokenMark className="dark rounded-lg" /> : null}
				<ShinyMark shiny={item.shiny} />
			</div>
		</CardStage>
	);
}

/** The heart of the wishlist; none on a copy of an item you have already. */
function CardWish({
	copy,
	itemId,
	places,
}: {
	copy: number | string | null | undefined;
	itemId: string | null | undefined;
	places: ItemPlaces | undefined;
}) {
	return !itemId || (copy && places?.owned) ? null : (
		<WishButton
			// On a phone below the drawer's handle and its close button.
			className="dark absolute top-2 right-2 z-10 bg-[#776b5f]/35 hover:bg-[#8c7f71] max-md:top-12 max-md:size-11"
			itemId={itemId}
		/>
	);
}

export function ItemPreviewCard({ item: given }: { item: PreviewItem }) {
	const { filling, item } = useCatalogFill(given);
	const waiting = useCardWait(filling, given.itemId);
	const color = previewNameColor(item);
	const kind = previewKindLine(item);
	const lines = previewLines(item);
	const description = previewDescription(item);
	// This copy's stats and what can be done with it (#1651).
	const { details, loading } = useItemDetails(item.tf2 ? null : item.serial);
	// Its places on the site, asked once for the mark and the links (#1619).
	const placed = item.tf2 ? null : item.itemId;
	// Not every copy has a serial, so your own copy goes by its id.
	const copy = item.copyId ?? item.serial;
	const { data: places, isLoading: placing } = useItemPlaces(placed, copy);
	// Titanium's metal and its light are the tile's own (item-frame.css).
	const frame = itemFrame(item.quality, { unusual: item.unusual });
	// For an item in general: which of your copies are Unusual (#1724).
	const unusualCopies =
		copy || item.unusual || !places
			? null
			: unusualCopiesText(places.owned, places.unusual);
	return (
		<div
			className="item-tip relative"
			data-filling={waiting || undefined}
			data-quality={frame["data-quality"]}
			ref={frame.ref}
			style={{ "--q": color } as CSSProperties}
		>
			<CardPicture
				details={details}
				item={item}
				unusual={frame["data-unusual"]}
			/>
			<CardWish copy={copy} itemId={placed} places={places} />
			<p className="item-tip-name" style={{ color: previewNameInk(item) }}>
				<ColouredText text={previewTitle(item)} />
			</p>
			<KindLine inBook={Boolean(places?.book?.collected)} kind={kind} />
			{loading && item.type === "Custom Weapon" ? (
				<WeaponStatsLoading />
			) : (
				<WeaponStats place="popover" weapon={details?.weapon} />
			)}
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
			<LazyPetStatBars
				className="dark item-tip-extra mx-auto max-w-56"
				stats={item.pet?.stats}
			/>
			{unusualCopies ? (
				<ul className="item-tip-lines">
					<li data-tone="unusual">{unusualCopies}</li>
				</ul>
			) : null}
			<ItemDetailsBlock details={details} place="popover" wear={item.wear} />
			{item.customText ? (
				<p className="item-tip-desc">{quoted(item.customText)}</p>
			) : null}
			{description ? <p className="item-tip-desc">{description}</p> : null}
			{item.inside ? <InsideRow inCard item={item.inside} /> : null}
			{item.extra ? <div className="item-tip-extra">{item.extra}</div> : null}
			<div className="item-tip-game empty:hidden">
				<ItemPreview accent={color} compact item={item} />
			</div>
			{placing ? (
				<p aria-hidden className="item-tip-extra">
					&nbsp;
				</p>
			) : null}
			{item.itemId && places?.howToGet ? (
				<HowToGetLine
					howToGet={places.howToGet}
					item={{ id: item.itemId, name: plainText(item.name) }}
				/>
			) : null}
			{item.itemId && !item.tf2 ? (
				<PreviewNumbers itemId={item.itemId} />
			) : null}
			<ItemInspectButton item={item} place="popover" weapon={details?.weapon} />
			{item.tf2 ? null : (
				<ItemPlaceLinks
					copy={copy}
					itemId={item.itemId}
					name={item.name}
					place="popover"
					quality={item.quality}
					serial={item.serial}
				/>
			)}
		</div>
	);
}
