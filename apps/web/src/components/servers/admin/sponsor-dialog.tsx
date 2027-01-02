"use client";

import {
	type RegistrySponsor,
	SPONSOR_NOTE_MAX,
	SPONSORED_SERVER_PLANS,
	type SponsoredServerPlan,
} from "@hype/contracts/staff-sponsored-servers";
import { Button } from "@hype/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { HeartHandshakeIcon, UserXIcon } from "lucide-react";
import { useId, useState } from "react";
import { Person } from "@/components/admin/kit/person";
import { PickerShell } from "@/components/admin/pickers/picker-shell";
import {
	type PickedPlayer,
	PlayerSummary,
} from "@/components/admin/pickers/player-field";
import { PlayerSearch } from "@/components/admin/pickers/player-search";
import { SimpleSelect } from "@/components/admin/simple-select";
import { ConfirmButton } from "@/components/core/confirm-button";
import { DateField } from "@/components/core/date-field";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { formatDate } from "@/lib/format";
import { toast } from "@/lib/toast";

const REGISTRY_KEY = ["servers", "admin", "registry"] as const;
const PLAN_OPTIONS = SPONSORED_SERVER_PLANS.map((p) => ({
	label: p,
	value: p,
}));

/** A registry server as the sponsor controls need it. */
export interface SponsorTarget {
	address: string;
	id: string;
	sponsor: RegistrySponsor | null;
}

const sponsorPath = (id: string) => `/api/servers/admin/registry/${id}/sponsor`;

/** "2027-03-01" in the viewer's own zone, for a date input. */
function localDay(iso: string | null): string {
	if (!iso) {
		return "";
	}
	const d = new Date(iso);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The end of a picked day in the viewer's zone, as an ISO date-time. */
const endOfDay = (day: string) => new Date(`${day}T23:59:59`).toISOString();

/** The sponsor column of the registry: owner, plan and paid-until day. */
export function SponsorCell({ sponsor }: { sponsor: RegistrySponsor | null }) {
	if (!sponsor) {
		return <span className="text-muted-foreground text-xs">None</span>;
	}
	const until = sponsor.paidUntil
		? `until ${formatDate(sponsor.paidUntil)}`
		: "no end date";
	return (
		<Person
			avatar={sponsor.ownerAvatar}
			id={sponsor.ownerId}
			name={sponsor.ownerName || sponsor.ownerSteamId || "No name"}
			size="sm"
			steamId={sponsor.ownerSteamId}
			sub={`${sponsor.plan}, ${until}`}
		/>
	);
}

const pickedOf = (sponsor: RegistrySponsor | null): PickedPlayer | null =>
	sponsor
		? {
				avatar: sponsor.ownerAvatar,
				id: sponsor.ownerId,
				name: sponsor.ownerName,
				steamId: sponsor.ownerSteamId,
			}
		: null;

function SponsorForm({
	server,
	onDone,
}: {
	server: SponsorTarget;
	onDone: () => void;
}) {
	const id = useId();
	const queryClient = useQueryClient();
	// The sponsor this form started from; the list behind it may move on.
	const [before] = useState(server.sponsor);
	const [owner, setOwner] = useState<PickedPlayer | null>(pickedOf(before));
	const [plan, setPlan] = useState<SponsoredServerPlan>(
		before?.plan ?? "Monthly"
	);
	const firstDay = localDay(before?.paidUntil ?? null);
	const [day, setDay] = useState(firstDay);
	const [note, setNote] = useState(before?.note ?? "");
	const save = useMutation({
		mutationFn: (ownerId: string) => {
			// A new note alone must not end the link with a paid order.
			const noteOnly =
				before?.ownerId === ownerId && before.plan === plan && firstDay === day;
			return noteOnly
				? api.patch<RegistrySponsor>(sponsorPath(server.id), { note, ownerId })
				: api.put<RegistrySponsor>(sponsorPath(server.id), {
						note,
						ownerId,
						plan,
						...(day ? { paidUntil: endOfDay(day) } : {}),
					});
		},
		onError: (e: Error) => toast.error(errorMessage(e, "Couldn't save")),
		onSuccess: () => {
			toast.success("Sponsor saved");
			queryClient.invalidateQueries({ queryKey: REGISTRY_KEY });
			onDone();
		},
	});
	if (!owner) {
		return (
			<PlayerSearch
				onPick={(u) =>
					setOwner({
						avatar: u.avatar,
						id: u.id,
						name: u.name,
						steamId: u.steamId,
					})
				}
			/>
		);
	}
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate(owner.id);
			}}
		>
			<FieldGroup>
				<div className="space-y-1.5">
					<div className="flex items-center justify-between gap-2">
						<span className="font-medium text-sm">Owner</span>
						<Button
							onClick={() => setOwner(null)}
							size="xs"
							type="button"
							variant="outline"
						>
							Change
						</Button>
					</div>
					<PlayerSummary balances={false} player={owner} />
				</div>
				<div className="grid gap-3 sm:grid-cols-2">
					<Field>
						<FieldLabel htmlFor={`${id}-plan`}>Plan</FieldLabel>
						<SimpleSelect
							className="w-full"
							id={`${id}-plan`}
							onChange={setPlan}
							options={PLAN_OPTIONS}
							value={plan}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${id}-until`}>Paid until</FieldLabel>
						<DateField
							id={`${id}-until`}
							kind="date"
							onChange={setDay}
							value={day}
						/>
						<FieldDescription>Leave empty for no end date.</FieldDescription>
					</Field>
				</div>
				<Field>
					<FieldLabel htmlFor={`${id}-note`}>Note</FieldLabel>
					<Input
						id={`${id}-note`}
						maxLength={SPONSOR_NOTE_MAX}
						onChange={(e) => setNote(e.target.value)}
						value={note}
					/>
					<FieldDescription>Only staff see it.</FieldDescription>
				</Field>
				<Button busy={save.isPending} type="submit">
					Save
				</Button>
			</FieldGroup>
		</form>
	);
}

/**
 * Root only: make a registry server sponsored by a player (no ticket or
 * order), change it, or remove the sponsor. The perks follow the server.
 */
export function SponsorActions({
	name,
	server,
}: {
	/** What the row calls the server, so its buttons say the same. */
	name: string;
	server: SponsorTarget;
}) {
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const remove = useMutation({
		mutationFn: () => api.delete(sponsorPath(server.id)),
		onError: (e: Error) => toast.error(errorMessage(e, "Couldn't remove")),
		onSuccess: () => {
			toast.success("Sponsor removed");
			queryClient.invalidateQueries({ queryKey: REGISTRY_KEY });
		},
	});
	const label = server.sponsor ? "Edit sponsor" : "Make sponsored";
	return (
		<>
			<Button
				aria-label={`${label}: ${name}`}
				className="pointer-coarse:size-11 max-sm:size-11"
				onClick={() => setOpen(true)}
				size="icon-xs"
				title={label}
				variant="ghost"
			>
				<HeartHandshakeIcon />
			</Button>
			{server.sponsor ? (
				<ConfirmButton
					busy={remove.isPending}
					className="pointer-coarse:size-11 max-sm:size-11"
					confirmLabel="Remove"
					description="The server loses its sponsor perks now. The record is kept."
					destructive
					label={`Remove the sponsor of ${name}`}
					onConfirm={() => remove.mutate()}
					size="icon-xs"
					title={`Remove the sponsor of ${name}?`}
					variant="ghost"
				>
					<UserXIcon />
				</ConfirmButton>
			) : null}
			<PickerShell
				description={`${server.address}. The owner gets the sponsor perks on this server.`}
				onOpenChange={setOpen}
				open={open}
				title={label}
			>
				{open ? (
					<SponsorForm onDone={() => setOpen(false)} server={server} />
				) : null}
			</PickerShell>
		</>
	);
}
