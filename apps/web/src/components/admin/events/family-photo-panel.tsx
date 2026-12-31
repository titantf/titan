"use client";

import type {
	FamilyPhoto,
	FamilyPhotoCancel,
	FamilyPhotoServerInput,
	FamilyPhotoStart,
	StaffFamilyPhotos,
} from "@hype/contracts/family-photo";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type FormEvent, useState } from "react";

import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { EventServerField } from "@/components/events/event-server-field";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";
import { formatUtcDate, formatViewerDateTime } from "@/lib/utc";

import { StatusPill } from "../kit/status-pill";
import { Panel, PanelTitle } from "../kit/surface";

const PATH = "/api/admin/family-photo";
const KEY = ["admin", "family-photo"] as const;

/** Sends one change; the answer is the whole panel again. */
function useChange<Body extends object>(
	send: (body: Body, idempotencyKey: string) => Promise<StaffFamilyPhotos>,
	done: string,
	after?: () => void
) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	return useMutation({
		mutationFn: (body: Body) => send(body, attempt.keyFor(body)),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			queryClient.setQueryData(KEY, res);
			toast.success(done);
			after?.();
		},
	});
}

function ServerForm({ data }: { data: StaffFamilyPhotos }) {
	const saved = data.server?.address ?? "";
	const [address, setAddress] = useState(saved);
	const save = useChange<FamilyPhotoServerInput>(
		(body, idempotencyKey) =>
			api.put<StaffFamilyPhotos>(`${PATH}/server`, body, { idempotencyKey }),
		"Saved. The sessions still to come are on this server."
	);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		save.mutate({ address: address.trim() });
	};
	return (
		<form className="grid gap-3" onSubmit={submit}>
			<Field>
				<FieldLabel htmlFor="ip">Photo server</FieldLabel>
				<EventServerField onChange={setAddress} value={address} />
				<FieldDescription>
					{data.server
						? `${data.server.name}. The map vote draws from its ${countLabel(data.maps, "map")}.`
						: "Without a server there is no map vote, and nobody gets in first."}
				</FieldDescription>
			</Field>
			<div className="flex justify-end">
				<Button
					busy={save.isPending}
					disabled={address.trim() === saved}
					type="submit"
				>
					Save server
				</Button>
			</div>
		</form>
	);
}

function StartForm() {
	const [day, setDay] = useState("");
	const start = useChange<FamilyPhotoStart>(
		(body, idempotencyKey) =>
			api.post<StaffFamilyPhotos>(PATH, body, { idempotencyKey }),
		"Added. Its six sessions are on the calendar.",
		() => setDay("")
	);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		start.mutate({ day });
	};
	return (
		<form className="grid gap-3" onSubmit={submit}>
			<Field>
				<FieldLabel htmlFor="family-photo-day">
					Hold one on another date
				</FieldLabel>
				<div className="flex flex-wrap gap-2">
					<Input
						className="min-w-0 flex-1"
						id="family-photo-day"
						onChange={(e) => setDay(e.target.value)}
						required
						type="date"
						value={day}
					/>
					<Button
						busy={start.isPending}
						disabled={!day}
						type="submit"
						variant="secondary"
					>
						Add weekend
					</Button>
				</div>
				<FieldDescription>
					The first of three days, with sessions at 12:00 and 20:00 UTC. The map
					vote needs at least three days before the first session.
				</FieldDescription>
			</Field>
		</form>
	);
}

type Round = FamilyPhoto["rounds"][number];

function RoundRow({ index, round }: { index: number; round: Round }) {
	const over = round.maps.some(({ votes }) => votes !== null);
	return (
		<li className="grid gap-1.5 text-sm">
			<div className="flex flex-wrap items-baseline justify-between gap-x-3">
				<Link
					className="font-medium text-brand-text hover:underline"
					href={`/forum/votes/${round.voteId}`}
				>
					Map vote, round {index + 1}
				</Link>
				<span className="text-muted-foreground text-xs">
					{over ? "Ended" : "Ends"} {formatViewerDateTime(round.endsAt)}
				</span>
			</div>
			<ul className="flex flex-wrap gap-1.5">
				{round.maps.map(({ map, votes }) => (
					<li className="rounded-md bg-tint px-2 py-1 text-xs" key={map}>
						{map}
						{votes === null ? null : (
							<span className="ml-1.5 text-muted-foreground tabular-nums">
								{votes}
							</span>
						)}
					</li>
				))}
			</ul>
		</li>
	);
}

function PhotoStatus({ photo }: { photo: FamilyPhoto }) {
	const last = photo.sessions.at(-1);
	if (photo.cancelled) {
		return <StatusPill tone="bad">Cancelled</StatusPill>;
	}
	if (last && Date.parse(last.endAt) < Date.now()) {
		return <StatusPill>Over</StatusPill>;
	}
	return photo.map ? (
		<StatusPill tone="good">On {photo.map}</StatusPill>
	) : (
		<StatusPill tone="accent">Coming</StatusPill>
	);
}

function PhotoCard({ photo }: { photo: FamilyPhoto }) {
	const cancel = useChange<FamilyPhotoCancel>(
		(body, idempotencyKey) =>
			api.post<StaffFamilyPhotos>(`${PATH}/${photo.day}/cancel`, body, {
				idempotencyKey,
			}),
		"Cancelled. Its sessions are off the calendar."
	);
	const toCome = photo.sessions.some(
		({ removed, startAt }) => !removed && Date.parse(startAt) > Date.now()
	);
	return (
		<li className="grid gap-4 rounded-lg bg-background/50 p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h3 className="font-semibold">Weekend of {formatUtcDate(photo.day)}</h3>
				<PhotoStatus photo={photo} />
			</div>
			<ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
				{photo.sessions.map(({ eventId, going, removed, startAt }) => (
					<li className="flex justify-between gap-3" key={eventId}>
						<Link className="hover:underline" href={`/events/${eventId}`}>
							{formatViewerDateTime(startAt)}
						</Link>
						<span className="text-muted-foreground tabular-nums">
							{removed ? "Removed" : `${going} going`}
						</span>
					</li>
				))}
			</ul>
			{photo.rounds.length > 0 ? (
				<ol className="grid gap-3">
					{photo.rounds.map((round, index) => (
						<RoundRow index={index} key={round.voteId} round={round} />
					))}
				</ol>
			) : null}
			{!photo.cancelled && toCome ? (
				<div className="flex justify-end">
					<ReasonDialog
						confirmLabel="Cancel weekend"
						description="Takes the sessions still to come off the calendar and closes the map vote. This can't be undone."
						destructive
						onConfirm={(reason) => cancel.mutateAsync({ reason })}
						title={`Cancel the weekend of ${formatUtcDate(photo.day)}?`}
						trigger={
							<Button busy={cancel.isPending} size="sm" variant="destructive">
								Cancel weekend
							</Button>
						}
					/>
				</div>
			) : null}
		</li>
	);
}

function PhotoPanel({ data }: { data: StaffFamilyPhotos }) {
	return (
		<Panel>
			<PanelTitle
				hint={`The weekend of ${formatUtcDate(data.next.day)} is added by itself on ${formatUtcDate(data.next.addedOn)}.`}
				title="Titan Family Photo"
			/>
			<div className="mt-4 grid gap-6 lg:grid-cols-2">
				<ServerForm data={data} key={data.server?.address ?? ""} />
				<StartForm />
			</div>
			{data.photos.length > 0 ? (
				<ul className="mt-6 grid gap-3">
					{data.photos.map((photo) => (
						<PhotoCard key={photo.day} photo={photo} />
					))}
				</ul>
			) : null}
		</Panel>
	);
}

/** The yearly family photo weekend (#385). Admins and up. */
export function FamilyPhotoPanel() {
	const query = useQuery({
		queryFn: () => api.get<StaffFamilyPhotos>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			errorTitle="Couldn't load the family photo"
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={3} />}
		>
			{query.data ? <PhotoPanel data={query.data} /> : null}
		</QueryState>
	);
}
