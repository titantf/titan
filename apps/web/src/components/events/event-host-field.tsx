"use client";

import {
	type PickedPlayer,
	PlayerField,
} from "@/components/admin/pickers/player-field";

import { FieldBox, SwitchField } from "./event-form-fields";
import { HostAvatar } from "./host-avatar";
import type { PublicProfile } from "./types";

/** The current host as the player picker shows it. */
export const pickedFromProfile = (
	profile: PublicProfile | null | undefined
): PickedPlayer | null =>
	profile
		? {
				avatar: profile.avatar,
				id: profile.userId,
				name: profile.name,
				steamId: profile.steamId,
			}
		: null;

/**
 * Who hosts the event. Staff pick the host with the shared player search (a
 * bottom sheet on phones); a new event without a pick is hosted by its
 * creator. Admins can also have Titan host it (no player). Players see the
 * host only: their events are always their own. So does a moderator who only
 * co-hosts the event.
 */
export function EventHostField({
	admin,
	creating,
	host,
	onHostChange,
	onSystemChange,
	picked,
	staff,
	system,
}: {
	admin: boolean;
	/** A new event (no host yet: the creator unless someone is picked). */
	creating: boolean;
	/** The saved host (edit form). */
	host: PublicProfile | null;
	onHostChange: (player: PickedPlayer | null) => void;
	onSystemChange: (system: boolean) => void;
	picked: PickedPlayer | null;
	/** May pick the host. */
	staff: boolean;
	system: boolean;
}) {
	return (
		<div className="space-y-4 md:col-span-2">
			{admin ? (
				<SwitchField
					checked={system}
					id="system"
					label="Hosted by Titan"
					note="No player hosts it. Turn it off to choose a host."
					onCheckedChange={onSystemChange}
				/>
			) : null}
			{system ? null : (
				<HostChoice
					creating={creating}
					host={host}
					onHostChange={onHostChange}
					picked={picked}
					staff={staff}
				/>
			)}
		</div>
	);
}

function HostChoice({
	creating,
	host,
	onHostChange,
	picked,
	staff,
}: {
	creating: boolean;
	host: PublicProfile | null;
	onHostChange: (player: PickedPlayer | null) => void;
	picked: PickedPlayer | null;
	staff: boolean;
}) {
	if (staff) {
		return (
			<div className="space-y-1.5">
				<PlayerField
					balances={false}
					label="Host"
					onChange={onHostChange}
					value={picked}
				/>
				{creating && !picked ? (
					<p className="text-muted-foreground text-xs">
						Leave it empty to host the event yourself.
					</p>
				) : null}
			</div>
		);
	}
	return (
		<FieldBox label="Host">
			<div className="flex min-h-8 items-center">
				{host ? (
					<HostAvatar profile={host} showName />
				) : (
					<span className="text-sm">{creating ? "You" : "Titan"}</span>
				)}
			</div>
		</FieldBox>
	);
}
