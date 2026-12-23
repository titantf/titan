"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { FlairSeasonProgress } from "@hype/contracts/flair";
import {
	type FlairKind,
	type FlairLoadout,
	findFlairItem,
} from "@hype/contracts/flair-catalog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { PlusIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { useWardrobeOwned } from "@/components/commerce/use-site-shop";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useMe } from "@/hooks/use-me";

import { AvatarSlot } from "./avatar-slot";
import {
	FlairPicture,
	FlairPreview,
	type FlairSelf,
	seasonProgressMap,
} from "./flair-preview";
import { LOOK_GROUPS, type LookSlot, slotLabel } from "./look-slots";
import { SlotTile } from "./look-tiles";
import { useMyFlair } from "./use-my-flair";

/**
 * The profile look in the Loadout's Site part: Flair (hats, frames,
 * backdrops, names, banners, effects) and the Wardrobe kinds (unusual effect,
 * stance, animated avatar, taunt) as loadout slots. One look for the whole
 * site, the same whatever in-game preset is current. The item picker is a
 * dialog, loaded as a chunk of its own when a slot is first pressed.
 * The inventory's Cosmetics show it as one panel beside the items (#1525).
 */
const LookPicker = dynamic(
	() => import("./look-picker").then((m) => m.LookPicker),
	{ ssr: false }
);

/** The dev preview's Wardrobe: nothing owned. */
const NO_WARDROBE_OWNED: ReadonlySet<string> = new Set<string>();

/** The slots of the panel: the kinds the inventory's Cosmetics hold. */
const PANEL_SLOTS = LOOK_GROUPS.flatMap(({ slots }) =>
	slots.filter((slot) => slot.source === "flair")
);

/** One slot with what is worn in it; a press opens the picker. */
function LookSlotTile({
	equipped,
	onPick,
	owner,
	slot,
}: {
	equipped: FlairLoadout;
	onPick: (slot: LookSlot) => void;
	/** SteamID64 the pictures are drawn for. */
	owner: string;
	slot: LookSlot;
}) {
	const label = slotLabel(slot);
	const id = slot.source === "flair" ? equipped[slot.kind] : undefined;
	const item = id ? findFlairItem(id) : undefined;
	return (
		<SlotTile
			ariaLabel={
				item ? `${label}: ${plainText(item.name)}` : `${label} (empty)`
			}
			label={label}
			onClick={() => onPick(slot)}
			quality={item?.quality}
			tip={slot.source === "wardrobe" ? "Sold in the Shop." : item?.blurb}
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
	seasonProgress,
	onEquip,
	wardrobeOwned = NO_WARDROBE_OWNED,
	avatarSlot,
	panel = false,
}: {
	self: FlairSelf;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	pending?: boolean;
	/** Progress toward the open season's items (from GET /api/flair/mine). */
	seasonProgress?: readonly FlairSeasonProgress[];
	onEquip: (kind: FlairKind, itemId: string | null) => void;
	/** The Wardrobe items the player owns: not locked in the picker. */
	wardrobeOwned?: ReadonlySet<string>;
	/** The Avatar slot (avatar-slot.tsx), first in the Avatar group. */
	avatarSlot?: ReactNode;
	/** One card with the preview and the Flair slots, to stand beside items. */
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
		/>
	);
	const picker = pickerMounted ? (
		<LookPicker
			equipped={equipped}
			onClose={() => setPicking(null)}
			onEquip={onEquip}
			owned={owned}
			pending={pending}
			progress={seasonProgressMap(seasonProgress)}
			self={self}
			slot={picking}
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
				<FlairPreview loadout={equipped} self={self} />
				{/* One row to swipe on a phone, so the items stay near. */}
				<div className="-mx-1 mt-2 flex gap-2 overflow-x-auto p-1 *:shrink-0 lg:flex-wrap">
					{avatarSlot}
					{PANEL_SLOTS.map(tile)}
				</div>
				{picker}
			</section>
		);
	}
	// Grid items for the Site part's grid: a preview card, then one card per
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

/** The signed-in player's profile look: the Loadout's, or as one `panel`. */
export function ProfileLook({ panel }: { panel?: boolean }) {
	const { data: me } = useMe();
	const { equip, mine } = useMyFlair();
	const wardrobeOwned = useWardrobeOwned();
	const profile = me?.profile;
	if (mine.isPending || !profile) {
		return <Skeleton className="h-48 w-full rounded-lg" />;
	}
	if (mine.isError) {
		return (
			<section className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
				Your look on the site could not be loaded. Try again in a moment.
			</section>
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
			owned={new Set(mine.data.owned)}
			panel={panel}
			pending={equip.isPending}
			seasonProgress={mine.data.seasonProgress}
			self={{
				avatar: profile.avatar,
				name: profile.name,
				nameColor: profile.nameColor,
				steamId: profile.steamId,
			}}
			wardrobeOwned={wardrobeOwned}
		/>
	);
}
