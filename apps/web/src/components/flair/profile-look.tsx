"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { FlairSeasonProgress } from "@hype/contracts/flair";
import type { FlairKind, FlairLoadout } from "@hype/contracts/flair-catalog";
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { PlusIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useMe } from "@/hooks/use-me";
import { toast } from "@/lib/toast";
import type { FlairSelf } from "./flair-preview";
import { FlairPicture, FlairPreview, seasonProgressMap } from "./flair-preview";
import type { LookSlot } from "./look-slots";
import { LOOK_GROUPS, slotLabel } from "./look-slots";
import { SlotTile } from "./look-tiles";
import { useMyFlair } from "./use-my-flair";

/**
 * The profile look inside Loadout: Flair (hats, frames, backdrops, names,
 * banners, effects) and the Wardrobe kinds (unusual effect, stance, animated
 * avatar, taunt) as loadout slots, next to the in-game presets. One look for
 * the whole site, the same whatever preset is current. The item picker is a
 * dialog, loaded as a chunk of its own when a slot is first pressed.
 */
const LookPicker = dynamic(
	() => import("./look-picker").then((m) => m.LookPicker),
	{ ssr: false }
);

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
	onLocked = (reason) => toast.info(reason),
}: {
	self: FlairSelf;
	owned: ReadonlySet<string>;
	equipped: FlairLoadout;
	pending?: boolean;
	/** Progress toward the open season's items (from GET /api/flair/mine). */
	seasonProgress?: readonly FlairSeasonProgress[];
	onEquip: (kind: FlairKind, itemId: string | null) => void;
	onLocked?: (reason: string) => void;
}) {
	const [picking, setPicking] = useState<LookSlot | null>(null);
	const pickerMounted = useOpenedOnce(picking !== null);
	// Grid items for the Loadout grid: a preview card, then one card per
	// group, styled like the in-game slot groups next to them.
	return (
		<>
			<section
				aria-label="How other players see you on the site"
				className="bg-tint scroll-mt-24 rounded-lg p-3"
				id="look"
			>
				<GroupTitle title="Your look" />
				<FlairPreview loadout={equipped} self={self} />
			</section>
			{LOOK_GROUPS.map((group) => (
				<section className="bg-tint rounded-lg p-3" key={group.title}>
					<GroupTitle title={group.title} />
					<div className="flex flex-wrap gap-2">
						{group.slots.map((slot) => {
							const label = slotLabel(slot);
							if (slot.source === "wardrobe") {
								return (
									<SlotTile
										ariaLabel={`${label} (empty)`}
										key={slot.kind}
										label={label}
										onClick={() => setPicking(slot)}
										tip="Sold in the Shop's cosmetics."
									>
										<PlusIcon className="text-muted-foreground size-5" />
									</SlotTile>
								);
							}
							const id = equipped[slot.kind];
							const item = id ? findFlairItem(id) : undefined;
							return (
								<SlotTile
									ariaLabel={
										item
											? `${label}: ${plainText(item.name)}`
											: `${label} (empty)`
									}
									key={slot.kind}
									label={label}
									onClick={() => setPicking(slot)}
									quality={item?.quality}
									tip={item?.blurb}
								>
									{item ? (
										<FlairPicture
											item={item}
											kind={slot.kind}
											owner={self.steamId}
										/>
									) : (
										<PlusIcon className="text-muted-foreground size-5" />
									)}
								</SlotTile>
							);
						})}
					</div>
				</section>
			))}
			{pickerMounted ? (
				<LookPicker
					equipped={equipped}
					onClose={() => setPicking(null)}
					onEquip={onEquip}
					onLocked={onLocked}
					owned={owned}
					pending={pending}
					progress={seasonProgressMap(seasonProgress)}
					self={self}
					slot={picking}
				/>
			) : null}
		</>
	);
}

/**
 * A group title like the loadout's own, tagged "Site": these slots dress
 * you on the website and stay the same whatever preset is current.
 */
function GroupTitle({ title }: { title: string }) {
	return (
		<div className="mb-2 flex items-center justify-between gap-2">
			<h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
				{title}
			</h3>
			<span
				className="bg-brand/15 text-foreground/80 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
				title="Shows on the website. The same for every preset."
			>
				<span aria-hidden className="bg-brand size-1.5 rounded-full" />
				Site, every preset
			</span>
		</div>
	);
}

/** Loadout: the signed-in player's profile look. */
export function ProfileLook() {
	const { data: me } = useMe();
	const { equip, mine } = useMyFlair();
	const profile = me?.profile;
	if (mine.isPending || !profile) {
		return <Skeleton className="h-48 w-full rounded-lg" />;
	}
	if (mine.isError) {
		return (
			<section className="bg-tint text-muted-foreground rounded-lg p-3 text-sm">
				Your look on the site could not be loaded. Try again in a moment.
			</section>
		);
	}
	return (
		<ProfileLookView
			equipped={mine.data.equipped}
			onEquip={(kind, itemId) => equip.mutate({ itemId, kind })}
			owned={new Set(mine.data.owned)}
			pending={equip.isPending}
			seasonProgress={mine.data.seasonProgress}
			self={{
				avatar: profile.avatar,
				name: profile.name,
				nameColor: profile.nameColor,
				steamId: profile.steamId,
			}}
		/>
	);
}
