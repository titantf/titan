"use client";

// The co-hosts in the event form (#1148). The main host and staff add and
// remove them; the change is saved with the form. A co-host sees the list and
// can only take themself off, which happens at once and leaves the event as it
// is.
import { EVENT_CO_HOSTS_MAX } from "@hype/contracts/events";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { PlusIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import { PickerShell } from "@/components/admin/pickers/picker-shell";
import { PlayerPicture } from "@/components/player/player-picture";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { CoHostPicker } from "./event-co-host-picker";
import { FieldBox } from "./event-form-fields";
import {
	editEventValues,
	eventRequestBody,
	saveErrorMessage,
} from "./event-form-values";
import { avatarUrl, HostName } from "./host-avatar";
import type { EventForEdit, PublicProfile } from "./types";

function CoHostRow({
	children,
	profile,
}: {
	children?: ReactNode;
	/** Missing when their account is gone. */
	profile: PublicProfile | undefined;
}) {
	return (
		<li className="flex items-center gap-3 rounded-lg bg-tint p-2">
			<div className="flex min-w-0 flex-1 items-center gap-2">
				{profile ? (
					<>
						<PlayerPicture
							player={{ ...profile, avatar: avatarUrl(profile.avatar) }}
						/>
						<HostName profile={profile} />
					</>
				) : (
					<span className="text-muted-foreground text-sm">Unknown player</span>
				)}
			</div>
			{children}
		</li>
	);
}

/** A co-host's way off the event: asks once, then saves only that. */
function TakeMeOff({ initial, meId }: { initial: EventForEdit; meId: string }) {
	const router = useRouter();
	const [asking, setAsking] = useState(false);
	const leave = useMutation({
		mutationFn: () =>
			api.patch(`/api/events/${initial.id}`, {
				...eventRequestBody(editEventValues(initial), undefined, initial),
				coHostIds: initial.coHostIds.filter((id) => id !== meId),
			}),
		onError: (error) => {
			toast.error(saveErrorMessage(error));
		},
		onSuccess: () => {
			toast.success("You no longer co-host this event");
			router.push("/events/my");
			router.refresh();
		},
	});
	return (
		<>
			<Button
				onClick={() => setAsking(true)}
				size="sm"
				type="button"
				variant="outline"
			>
				Take me off
			</Button>
			<PickerShell
				description="You can no longer edit this event, and what you changed here is not saved. Only the main host can add you again."
				onOpenChange={setAsking}
				open={asking}
				title="Stop co-hosting?"
			>
				<div className="flex flex-wrap justify-end gap-2">
					<Button
						onClick={() => setAsking(false)}
						type="button"
						variant="outline"
					>
						Stay
					</Button>
					<Button
						busy={leave.isPending}
						disabled={leave.isSuccess}
						onClick={() => leave.mutate()}
						type="button"
						variant="destructive"
					>
						Take me off
					</Button>
				</div>
			</PickerShell>
		</>
	);
}

export function EventCoHostsField({
	canChange,
	hostId,
	ids,
	initial,
	meId,
	onChange,
	onPicked,
	picked,
}: {
	/** The main host, staff, or whoever creates the event. */
	canChange: boolean;
	/** The main host as picked in the form: they cannot co-host too. */
	hostId: string | null;
	ids: string[];
	initial?: EventForEdit;
	meId: string | undefined;
	onChange: (ids: string[]) => void;
	onPicked: (player: PublicProfile) => void;
	/** Everybody added while the form is open. */
	picked: readonly PublicProfile[];
}) {
	const [picking, setPicking] = useState(false);
	// Who the ids are: those saved on the event, then each one added here.
	const known = new Map(
		[...(initial?.coHosts ?? []), ...picked].map((p) => [p.userId, p])
	);
	return (
		<FieldBox
			label="Co-hosts"
			note={
				canChange
					? `Up to ${EVENT_CO_HOSTS_MAX} players who can edit the event with you, and see it before it is approved. They cannot delete it or change its hosts.`
					: "Only the main host can change this list."
			}
			wide
		>
			{ids.length > 0 ? (
				<ul className="space-y-2">
					{ids.map((id) => {
						const profile = known.get(id);
						return (
							<CoHostRow key={id} profile={profile}>
								{canChange ? (
									<Button
										aria-label={`Remove ${profile?.name || "this co-host"}`}
										onClick={() => onChange(ids.filter((i) => i !== id))}
										size="icon-sm"
										type="button"
										variant="ghost"
									>
										<XIcon />
									</Button>
								) : null}
								{!canChange && initial && id === meId ? (
									<TakeMeOff initial={initial} meId={id} />
								) : null}
							</CoHostRow>
						);
					})}
				</ul>
			) : null}
			{canChange ? (
				<>
					<Button
						disabled={ids.length >= EVENT_CO_HOSTS_MAX}
						onClick={() => setPicking(true)}
						type="button"
						variant="outline"
					>
						<PlusIcon />
						Add a co-host
					</Button>
					<CoHostPicker
						onOpenChange={setPicking}
						onPick={(player) => {
							onPicked(player);
							onChange([...ids, player.userId]);
							setPicking(false);
						}}
						open={picking}
						taken={hostId ? [hostId, ...ids] : ids}
					/>
				</>
			) : null}
		</FieldBox>
	);
}
