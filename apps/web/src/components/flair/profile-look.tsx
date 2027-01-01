"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	type FlairKind,
	type FlairLoadout,
	findFlairItem,
	shownFlair,
	themeHides,
} from "@hype/contracts/flair-catalog";
import { flairBlurb } from "@hype/contracts/flair-words";
import {
	findWardrobeItem,
	type WardrobeKind,
	type WardrobeLoadout,
} from "@hype/contracts/wardrobe-catalog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { PlusIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { useMyWardrobe } from "@/components/commerce/use-site-shop";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { QueryError } from "@/components/site/query-state";
import { LookImage } from "@/components/wardrobe/look-image";
import { PoseTile } from "@/components/wardrobe/pose-tile";
import { useWearWardrobe } from "@/components/wardrobe/use-wear-wardrobe";
import { useMe } from "@/hooks/use-me";

import { AvatarSlot } from "./avatar-slot";
import { DesignSlotTile, designIn } from "./design-slot";
import { FlairPicture, FlairPreview, type FlairSelf } from "./flair-preview";
import {
	LOOK_GROUPS,
	type LookListKind,
	type LookSlot,
	slotLabel,
	wornLook,
} from "./look-slots";
import { SlotTile } from "./look-tiles";
import { useMyFlair } from "./use-my-flair";

/**
 * The profile look in the Loadout's Website part: Flair (hats, frames,
 * backdrops, names, banners, effects, themes) and the Wardrobe (unusual effect,
 * pose) as loadout slots. One look for the whole site, the same whatever in-game preset is current. The item picker is a
 * dialog, loaded as a chunk of its own when a slot is first pressed.
 * The inventory's Site Look shows it as one panel beside the items (#1525).
 */
const LookPicker = dynamic(
	() => import("./look-picker").then((m) => m.LookPicker),
	{ ssr: false }
);

/** The dev preview's Wardrobe: nothing owned. */
const NO_WARDROBE_OWNED: ReadonlySet<string> = new Set<string>();
const NO_WARDROBE_WORN: WardrobeLoadout = {};
const noWardrobe = () => undefined;

/** The slots of the panel: every kind the inventory's Site Look holds. */
const PANEL_SLOTS = LOOK_GROUPS.flatMap(({ slots }) => slots);

/** A Wardrobe slot with what is worn in it, moving when it moves; a press
 * opens the picker. */
function WardrobeSlotTile({
	kind,
	label,
	onClick,
	worn,
}: {
	kind: LookListKind;
	label: string;
	onClick: () => void;
	worn: WardrobeLoadout;
}) {
	const id = wornLook(worn, kind);
	const mine = useMyWardrobe();
	// One of TF2's own (#1888) has its name and picture from the server.
	const item = id
		? (findWardrobeItem(id) ??
			mine.data?.items.find((listed) => listed.id === id))
		: undefined;
	const name = item ? plainText(item.name) : "a TF2 look";
	const image = item?.image ?? "";
	let picture = <PlusIcon className="size-5 text-muted-foreground" />;
	if (id) {
		picture =
			kind === "pose" ? (
				<PoseTile
					className="absolute inset-0.5 size-auto"
					id={id}
					image={image}
				/>
			) : (
				<LookImage className="p-1" id={id} image={image} live={Boolean(item)} />
			);
	}
	return (
		<SlotTile
			ariaLabel={id ? `${label}: ${name}` : `${label} (empty)`}
			label={label}
			onClick={onClick}
			quality={id && (kind === "unusual" ? "Unusual" : "Unique")}
			tip={id ? item?.blurb : "Press to see them all."}
		>
			{picture}
		</SlotTile>
	);
}

/** One slot with what is worn in it; a press opens the picker. */
function LookSlotTile({
	equipped,
	onPick,
	owner,
	slot,
	wardrobe,
}: {
	equipped: FlairLoadout;
	onPick: (slot: LookSlot) => void;
	/** SteamID64 the pictures are drawn for. */
	owner: string;
	slot: LookSlot;
	wardrobe: WardrobeLoadout;
}) {
	const label = slotLabel(slot);
	if (slot.source === "wardrobe") {
		return (
			<WardrobeSlotTile
				kind={slot.kind}
				label={label}
				onClick={() => onPick(slot)}
				worn={wardrobe}
			/>
		);
	}
	const id = shownFlair(equipped)[slot.kind];
	const item = id ? findFlairItem(id) : undefined;
	const design = designIn(equipped, slot.kind);
	if (design) {
		return (
			<DesignSlotTile
				design={design}
				label={label}
				onClick={() => onPick(slot)}
			/>
		);
	}
	const tip = themeHides(equipped, slot.kind)
		? "Your profile theme brings its own. Press to wear yours on top."
		: item && flairBlurb(item);
	return (
		<SlotTile
			ariaLabel={
				item ? `${label}: ${plainText(item.name)}` : `${label} (empty)`
			}
			label={label}
			onClick={() => onPick(slot)}
			quality={item?.quality}
			tip={tip}
		>
			{item ? (
				<FlairPicture item={item} kind={item.kind} owner={owner} />
			) : (
				<PlusIcon className="size-5 text-muted-foreground" />
			)}
		</SlotTile>
	);
}

/**
 * The profile look as a plain view (no data fetching), so the dev preview
 * page can draw it from sample data.
 */
export function ProfileLookView({
	self,
	owned,
	equipped,
	pending = false,
	onEquip,
	onWardrobe = noWardrobe,
	wardrobeEquipped = NO_WARDROBE_WORN,
	wardrobeOwned = NO_WARDROBE_OWNED,
	avatarSlot,
	panel = false,
}: {
	self: FlairSelf;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	pending?: boolean;
	onEquip: (kind: FlairKind, itemId: string | null) => void;
	onWardrobe?: (kind: WardrobeKind, itemId: string | null) => void;
	/** The Wardrobe items the player wears. */
	wardrobeEquipped?: WardrobeLoadout;
	/** The Wardrobe items the player owns: not locked in the picker. */
	wardrobeOwned?: ReadonlySet<string>;
	/** The Avatar slot (avatar-slot.tsx), first in the Avatar group. */
	avatarSlot?: ReactNode;
	/** One card with the preview and the slots, to stand beside items. */
	panel?: boolean;
}) {
	const [picking, setPicking] = useState<LookSlot | null>(null);
	const pickerMounted = useOpenedOnce(picking !== null);
	const tile = (slot: LookSlot) => (
		<LookSlotTile
			equipped={equipped}
			key={slot.kind}
			onPick={setPicking}
			owner={self.steamId}
			slot={slot}
			wardrobe={wardrobeEquipped}
		/>
	);
	const picker = pickerMounted ? (
		<LookPicker
			equipped={equipped}
			onClose={() => setPicking(null)}
			onEquip={onEquip}
			onWardrobe={onWardrobe}
			owned={owned}
			pending={pending}
			self={self}
			slot={picking}
			wardrobeEquipped={wardrobeEquipped}
			wardrobeOwned={wardrobeOwned}
		/>
	) : null;
	if (panel) {
		return (
			<section
				aria-label="How other players see you on the site"
				className="rounded-lg bg-tint p-3"
			>
				<GroupTitle title="Your look" />
				<FlairPreview card={false} loadout={equipped} self={self} />
				{/* One row to swipe on a phone, so the items stay near. */}
				<div className="-mx-1 mt-2 flex gap-2 overflow-x-auto p-1 *:shrink-0 lg:flex-wrap">
					{avatarSlot}
					{PANEL_SLOTS.map(tile)}
				</div>
				{picker}
			</section>
		);
	}
	// Grid items for the Website part's grid: a preview card, then one card per
	// group, styled like the in-game slot groups.
	return (
		<>
			<section
				aria-label="How other players see you on the site"
				className="scroll-mt-24 rounded-lg bg-tint p-3"
				id="look"
			>
				<GroupTitle title="Your look" />
				<FlairPreview loadout={equipped} self={self} />
			</section>
			{LOOK_GROUPS.map((group) => (
				<section className="rounded-lg bg-tint p-3" key={group.title}>
					<GroupTitle title={group.title} />
					<div className="flex flex-wrap gap-2">
						{group.title === "Avatar" ? avatarSlot : null}
						{group.slots.map(tile)}
					</div>
				</section>
			))}
			{picker}
		</>
	);
}

/** A group title like the in-game loadout's own. */
function GroupTitle({ title }: { title: string }) {
	return (
		<h3 className="mb-2 font-medium text-muted-foreground text-xs uppercase tracking-wide">
			{title}
		</h3>
	);
}

/** The same boxes while the look is read, so the cards below stay put. */
function ProfileLookLoading() {
	return (
		<>
			<section className="rounded-lg bg-tint p-3">
				<GroupTitle title="Your look" />
				<Skeleton className="h-144 w-full rounded-lg" />
			</section>
			{LOOK_GROUPS.map((group) => (
				<section className="rounded-lg bg-tint p-3" key={group.title}>
					<GroupTitle title={group.title} />
					<div className="flex flex-wrap gap-2">
						{group.title === "Avatar" ? (
							<Skeleton className="h-24 w-20 rounded-[13px]" />
						) : null}
						{group.slots.map((slot) => (
							<Skeleton className="h-24 w-20 rounded-[13px]" key={slot.kind} />
						))}
					</div>
				</section>
			))}
		</>
	);
}

/** The signed-in player's profile look: the Loadout's, or as one `panel`. */
export function ProfileLook({ panel }: { panel?: boolean }) {
	const { data: me } = useMe();
	const { equip, mine } = useMyFlair();
	const wardrobe = useMyWardrobe();
	const wear = useWearWardrobe();
	const profile = me?.profile;
	if (mine.isPending || !profile) {
		return panel ? (
			<Skeleton className="h-48 w-full rounded-lg" />
		) : (
			<ProfileLookLoading />
		);
	}
	if (mine.isLoadingError) {
		return (
			<QueryError
				// Both columns of the Loadout's grid.
				className={panel ? undefined : "border border-dashed md:col-span-2"}
				error={mine.error}
				onRetry={() => mine.refetch()}
				title="Couldn't load your look"
			/>
		);
	}
	return (
		<ProfileLookView
			avatarSlot={
				<AvatarSlot
					avatar={profile.avatar}
					name={profile.name}
					steamId={profile.steamId}
				/>
			}
			equipped={mine.data.equipped}
			onEquip={(kind, itemId) => equip.mutate({ itemId, kind })}
			onWardrobe={(kind, itemId) => wear.mutate({ itemId, kind })}
			owned={new Set(mine.data.owned)}
			panel={panel}
			self={{
				avatar: profile.avatar,
				name: profile.name,
				nameColor: profile.nameColor,
				steamId: profile.steamId,
			}}
			wardrobeEquipped={wardrobe.data?.equipped}
			wardrobeOwned={new Set(wardrobe.data?.owned)}
		/>
	);
}
