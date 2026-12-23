"use client";

// The one in-game preview of an item, the same in the hover card, the shop
// dialog, the inventory inspect window and the market item page: the sound
// player, the chat box, the text item in its game spot, or a merc running
// with the trail or wearing the emote, as itemPreviewKind decides. Kinds with
// no preview render nothing, and their places show the normal picture and no
// Preview button.
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";

import { plainText } from "@/components/name-tags/coloured-text";
import { itemSound } from "@/lib/item-sounds";
import { itemImageUrl } from "@/lib/items";

import { EffectPreview } from "../effect-preview";
import { ChatPreview } from "./chat-preview";
import { itemPreviewKind, soundWhen } from "./item-preview-kind";
import { type PreviewItem, previewNameColor } from "./preview-data";
import { SoundPreview } from "./sound-preview";
import { SpritePreview } from "./sprite-preview";
import { useMissingSound } from "./use-missing-sound";

const SiteLookPreview = dynamic(() =>
	import("./site-look-preview").then((m) => m.SiteLookPreview)
);

/** The game's dark panel the full previews sit on, in both site themes. */
const PANEL = "rounded-lg bg-[#2a241e] p-3 text-[#fbeccb]";

/**
 * The preview of an item whose fields are already filled (useItemPreview).
 * `compact` is the hover card's: no panel of its own and no extra lines.
 */
export function ItemPreview({
	item,
	compact = false,
	accent,
	className,
}: {
	item: PreviewItem;
	compact?: boolean;
	/** Colour of a sound's played part; the quality colour by default. */
	accent?: string;
	className?: string;
}) {
	const missing = useMissingSound(itemSound(item.type, item.function));
	const kind = item.tf2 || missing ? "none" : itemPreviewKind(item);
	if (kind === "sound") {
		const sound = itemSound(item.type, item.function);
		if (!sound) {
			return null;
		}
		const player = (
			<SoundPreview
				accent={accent ?? previewNameColor(item)}
				name={plainText(item.name)}
				sound={sound}
			/>
		);
		if (compact) {
			return player;
		}
		const when = soundWhen(item.type);
		return (
			<div className={cn(PANEL, "grid gap-2", className)}>
				{player}
				{when ? <p className="text-[#a59a86] text-xs">{when}</p> : null}
			</div>
		);
	}
	if (kind === "chat") {
		return compact ? (
			<ChatPreview item={item} />
		) : (
			<div className={cn(PANEL, className)}>
				<ChatPreview item={item} />
			</div>
		);
	}
	if (kind === "trail" || kind === "emote") {
		return (
			<SpritePreview
				className={className}
				compact={compact}
				kind={kind}
				name={plainText(item.name)}
				sprite={itemImageUrl(item.image)}
			/>
		);
	}
	if (kind === "site") {
		return (
			<SiteLookPreview
				className={className}
				compact={compact}
				fn={item.function}
			/>
		);
	}
	if (kind === "effect") {
		const effect = (
			<EffectPreview item={{ fn: item.function, type: item.type }} />
		);
		return className ? <div className={className}>{effect}</div> : effect;
	}
	return null;
}
