"use client";

// The Loadout's Avatar slot (#434): the picture the player wears now, and
// the picker that changes it (./avatar-change.tsx).

import { PlayerPicture } from "@/components/player/player-picture";
import { AvatarChange } from "./avatar-change";
import { SlotTile } from "./look-tiles";

export function AvatarSlot({
	avatar,
	name,
	steamId,
}: {
	/** The picture worn now (the profile's avatar). */
	avatar: string | null | undefined;
	name: string;
	steamId: string;
}) {
	return (
		<AvatarChange name={name} steamId={steamId}>
			{(open) => (
				<SlotTile
					ariaLabel="Avatar: change the picture next to your name"
					label="Avatar"
					onClick={open}
					quality="Common"
					tip="Your Steam avatar or your Titan 3D avatar."
				>
					<PlayerPicture className="size-16" player={{ avatar, name }} />
				</SlotTile>
			)}
		</AvatarChange>
	);
}
