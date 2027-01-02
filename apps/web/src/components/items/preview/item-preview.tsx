"use client";

// The one in-game preview of an item, the same in the hover card, the shop
// dialog, the inventory inspect window and the market item page: the sound
// player, the chat box, the text item in its game spot, a merc running with
// the trail or wearing the emote or AFK sprite, a title above your character,
// a robot head's own model, a pet egg in its nest, a kept weapon in its class's
// hands, a custom taunt danced by its class, a mini hat on a pet or a building,
// a Backbling on the back of a class, or an Unusual copy's effect, as
// itemPreviewKind decides.
// Kinds with no preview render nothing, and their places show the normal
// picture and no Preview button.
import {
	buildingTitleText,
	isBuildingTitleItemType,
} from "@hype/contracts/building-titles";
import { shownColourSpec } from "@hype/contracts/item-paint";
import { siteItemOfFunction } from "@hype/contracts/site-items";
import { TITLE_SIZE_NORMAL } from "@hype/contracts/title-size";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { plainText } from "@/components/name-tags/coloured-text";
import { useMe } from "@/hooks/use-me";
import { itemSound } from "@/lib/item-sounds";
import { itemImageUrl } from "@/lib/items";
import { optionalPart } from "@/lib/optional-part";

import { paintFirstColour, shownWords } from "../../paint/paint-look";
import { EffectPreview } from "../effect-preview";
import { ChatPreview } from "./chat-preview";
import { itemPreviewKind, soundWhen } from "./item-preview-kind";
import { type PreviewItem, previewNameColor } from "./preview-data";
import { SoundPreview } from "./sound-preview";
import { SpritePreview } from "./sprite-preview";
import { useMissingSound } from "./use-missing-sound";

const SiteLookPreview = dynamic(
	() => import("./site-look-preview").then((m) => m.SiteLookPreview),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

const SizedTitle = dynamic(
	() => import("../../title-size/sized-title").then((m) => m.SizedTitle),
	{ loading: () => null }
);

const TitleOverBuilding = dynamic(
	() =>
		import("../../workshop/designer/game-scenes").then(
			(m) => m.TitleOverBuilding
		),
	{ loading: () => null }
);

const UnusualBackdrop = dynamic(
	() =>
		optionalPart(import("./unusual-backdrop").then((m) => m.UnusualBackdrop)),
	{ loading: () => null }
);

const UnusualPicture = dynamic(
	() => import("./unusual-picture").then((m) => m.UnusualPicture),
	{ loading: () => null }
);

// The kept weapon in 3D: its place is as high as its stage while it loads.
const WeaponPreview = dynamic(
	() => import("./weapon-preview").then((m) => m.WeaponPreview),
	{ loading: () => <div className="h-[var(--stage-h,18rem)] w-full" /> }
);

// The dance in 3D, the same.
const TauntPreview = dynamic(
	() => import("./taunt-preview").then((m) => m.TauntPreview),
	{ loading: () => <div className="h-[var(--stage-h,18rem)] w-full" /> }
);

// The egg in its nest, the same as the head.
const EggStage = dynamic(
	() => import("../../pets/egg-3d/egg-stage").then((m) => m.EggStage),
	{
		loading: () => <div className="aspect-video min-h-[260px] w-full" />,
		ssr: false,
	}
);

// The 3D head: loaded when its preview opens.
const RobotHeadStage = dynamic(
	() => import("./robot-head-stage").then((m) => m.RobotHeadStage),
	{ loading: () => <div className="tf2-skin-stage" />, ssr: false }
);

// The hat on a pet or a building in 3D, with its switch under it: the same.
const MiniHatStage = dynamic(
	() => import("./mini-hat-stage").then((m) => m.MiniHatStage),
	{
		loading: () => (
			<div className="grid gap-2">
				<div className="tf2-skin-stage" />
				<div className="h-7" />
			</div>
		),
		ssr: false,
	}
);

// The Backbling on a class's back in 3D, the same.
const BackblingStage = dynamic(
	() => import("./backbling-stage").then((m) => m.BackblingStage),
	{ loading: () => <div className="h-72 w-full" /> }
);

/** The game's dark panel the full previews sit on, in both site themes. */
const PANEL = "rounded-lg bg-[#2a241e] p-3 text-[#fbeccb]";

/*
 * The previews above come in chunks of their own. The place of each is kept
 * while it loads, so the item card opens at its full height (#1621). A title's
 * and a building title's are the least they take: the words can need more.
 */
const TITLE_PLACE = "min-h-[276px] sm:min-h-[284px]";
const BUILDING_TITLE_PLACE = "min-h-[192px] sm:min-h-[200px]";

/** The place of a site look: a clip, or your own card with the look on. */
function siteLookPlace(fn: string | null | undefined, signedIn: boolean) {
	const look = siteItemOfFunction(fn);
	if (!look) {
		return "";
	}
	if (look.source === "wardrobe") {
		return "aspect-[4/3]";
	}
	if (look.id.startsWith("theme-")) {
		return signedIn ? "min-h-[245px] md:min-h-[285px]" : "aspect-[8/5]";
	}
	return signedIn ? "min-h-[201px] md:min-h-[217px]" : "min-h-28";
}

/** The effect of an Unusual copy, to go behind a title's words. */
const effectOf = ({ unusual }: PreviewItem) =>
	unusual ? <UnusualBackdrop effectId={unusual.id} /> : null;

/** A title above your character, in its colour and at its size (#1676). */
function TitlePreview({
	item,
	className,
}: {
	item: PreviewItem;
	className?: string;
}) {
	return (
		<div className={cn(TITLE_PLACE, className)}>
			<SizedTitle
				effect={effectOf(item)}
				percent={item.titleSize?.percent ?? TITLE_SIZE_NORMAL}
				spec={shownColourSpec(item)}
				words={shownWords(item.name)}
			/>
		</div>
	);
}

/** An Unusual copy of a kind without a preview of its own (#1727). */
function UnusualPreview({
	item,
	className,
}: {
	item: PreviewItem;
	className?: string;
}) {
	if (isBuildingTitleItemType(item.type)) {
		return (
			<div className={cn(BUILDING_TITLE_PLACE, className)}>
				<TitleOverBuilding
					color={paintFirstColour(shownColourSpec(item))}
					effect={effectOf(item)}
					words={buildingTitleText(plainText(item.name))}
				/>
			</div>
		);
	}
	return item.unusual ? (
		<div className={cn("aspect-video w-full", className)}>
			<UnusualPicture
				effect={item.unusual}
				image={item.image}
				name={plainText(item.name)}
			/>
		</div>
	) : null;
}

/** A site look on the hover card, at its full height from the start. */
function SiteLookOnCard({ item }: { item: PreviewItem }) {
	const { data: me } = useMe();
	return (
		<div className={siteLookPlace(item.function, Boolean(me))}>
			<SiteLookPreview
				compact
				fn={item.function}
				image={item.image}
				name={plainText(item.name)}
			/>
		</div>
	);
}

/** A site look: on the hover card, or on a page with its own panel. */
function SitePreview({
	item,
	compact,
	className,
}: {
	item: PreviewItem;
	compact: boolean;
	className?: string;
}) {
	return compact ? (
		<SiteLookOnCard item={item} />
	) : (
		<SiteLookPreview
			className={className}
			fn={item.function}
			image={item.image}
			name={plainText(item.name)}
		/>
	);
}

/** A 3D effect item, with an Unusual copy's effect. */
function EffectItemPreview({
	item,
	className,
}: {
	item: PreviewItem;
	className?: string;
}) {
	const effect = (
		<EffectPreview
			item={{ fn: item.function, type: item.type }}
			unusual={item.unusual?.id}
		/>
	);
	return className ? <div className={className}>{effect}</div> : effect;
}

/**
 * A robot head as the game's own model. The hover card's picture is already
 * this model: moving over an inventory never loads 3D.
 */
function HeadPreview({
	item,
	compact,
	className,
}: {
	item: PreviewItem;
	compact: boolean;
	className?: string;
}) {
	return compact ? null : (
		<RobotHeadStage
			className={className}
			image={item.image}
			name={plainText(item.name)}
		/>
	);
}

/**
 * A kept weapon in its class's hands. The hover card has its picture and stats
 * already. Its one 3D figure is an Exotic's robot, at its top
 * (exotic-robot.tsx).
 */
function KeptWeaponPreview({
	item,
	compact,
	className,
}: {
	item: PreviewItem;
	compact: boolean;
	className?: string;
}) {
	return compact ? null : (
		<WeaponPreview
			className={className}
			name={plainText(item.name)}
			serial={item.serial}
		/>
	);
}

/**
 * A custom taunt, danced. The hover card keeps to the picture, with the effect
 * of an Unusual copy: moving over an inventory never loads 3D.
 */
function DancePreview({
	item,
	compact,
	className,
}: {
	item: PreviewItem;
	compact: boolean;
	className?: string;
}) {
	return compact ? (
		<UnusualPreview item={item} />
	) : (
		<TauntPreview
			className={className}
			image={item.image}
			slug={item.function}
			unusual={item.unusual?.id}
		/>
	);
}

/**
 * A mini hat on a pet or a building. The hover card keeps to the picture, with
 * the effect of an Unusual copy, as a custom taunt does.
 */
function HatPreview({
	item,
	compact,
	className,
}: {
	item: PreviewItem;
	compact: boolean;
	className?: string;
}) {
	return compact ? (
		<UnusualPreview item={item} />
	) : (
		<MiniHatStage
			className={className}
			image={item.image}
			name={plainText(item.name)}
			slug={item.function}
			unusual={item.unusual?.id}
		/>
	);
}

/**
 * A Backbling on the back of a class. The hover card keeps to the picture, with
 * the effect of an Unusual copy, as a custom taunt does.
 */
function BackPreview({
	item,
	compact,
	className,
}: {
	item: PreviewItem;
	compact: boolean;
	className?: string;
}) {
	return compact ? (
		<UnusualPreview item={item} />
	) : (
		<BackblingStage
			className={className}
			image={item.image}
			name={plainText(item.name)}
			paint={item.paint?.spec}
			slug={item.function}
			unusual={item.unusual?.id}
		/>
	);
}

/** A sound item's player, with the line that says when it plays in game. */
function SoundItemPreview({
	item,
	compact,
	accent,
	className,
}: {
	item: PreviewItem;
	compact: boolean;
	accent?: string;
	className?: string;
}) {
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
	const when = soundWhen(item.type, item.function);
	return (
		<div className={cn(PANEL, "grid gap-2", className)}>
			{player}
			{when ? <p className="text-[#a59a86] text-xs">{when}</p> : null}
		</div>
	);
}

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
		return (
			<SoundItemPreview
				accent={accent}
				className={className}
				compact={compact}
				item={item}
			/>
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
	if (kind === "trail" || kind === "emote" || kind === "afk") {
		return (
			<SpritePreview
				className={className}
				compact={compact}
				kind={kind}
				name={plainText(item.name)}
				paint={item.paint?.spec}
				sprite={itemImageUrl(item.image)}
				unusual={item.unusual}
			/>
		);
	}
	if (kind === "site") {
		return <SitePreview className={className} compact={compact} item={item} />;
	}
	if (kind === "title") {
		return <TitlePreview className={className} item={item} />;
	}
	if (kind === "weapon") {
		return (
			<KeptWeaponPreview className={className} compact={compact} item={item} />
		);
	}
	if (kind === "taunt") {
		return <DancePreview className={className} compact={compact} item={item} />;
	}
	if (kind === "hat") {
		return <HatPreview className={className} compact={compact} item={item} />;
	}
	if (kind === "back") {
		return <BackPreview className={className} compact={compact} item={item} />;
	}
	if (kind === "unusual") {
		return <UnusualPreview className={className} item={item} />;
	}
	if (kind === "model") {
		return <HeadPreview className={className} compact={compact} item={item} />;
	}
	if (kind === "egg") {
		// The hover card's picture is this very egg.
		return compact ? null : (
			<EggStage
				className={className}
				fn={item.function}
				image={item.image}
				name={plainText(item.name)}
			/>
		);
	}
	if (kind === "effect") {
		return <EffectItemPreview className={className} item={item} />;
	}
	return null;
}
