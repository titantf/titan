"use client";

import type {
	Strike,
	StrikeConfirmedResponse,
	StrikeRemovedResponse,
	StrikesResponse,
} from "@hype/contracts/strikes";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { staffPlayerHref } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { StrikeDialog } from "./strike-dialog";
import { strikeOrigin, strikeState, strikesPill } from "./strike-format";

/**
 * The player's strikes (#221): the count, every strike with who gave it and
 * why, and the actions the viewer may take: give one, take one back, and
 * confirm or decline a permanent ban that waits.
 */
export function StrikesPanel({
	name,
	staff,
	userId,
}: {
	name: string;
	/** The player has a staff role. */
	staff: boolean;
	userId: string;
}) {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryFn: () =>
			api.get<StrikesResponse>(`/api/admin/users/${userId}/strikes`),
		queryKey: ["admin", "user", userId, "strikes"],
	});
	// The player's page too: a strike can ban, unban and change the role.
	const onDone = () =>
		queryClient.invalidateQueries({ queryKey: ["admin", "user", userId] });
	const { data } = query;
	const pill = data && !data.hidden ? strikesPill(data) : null;
	return (
		<Panel flush>
			<PanelTitle
				actions={
					data ? (
						<>
							{pill ? (
								<StatusPill tone={pill.tone}>{pill.label}</StatusPill>
							) : null}
							{data.canGive ? (
								<StrikeDialog
									name={name}
									onDone={onDone}
									staff={staff}
									strikes={data}
									userId={userId}
								/>
							) : null}
						</>
					) : null
				}
				className="p-4 md:px-5"
				hint="Warnings that count, newest first. They don't expire."
				title="Strikes"
			/>
			<QueryState
				empty={null}
				error={firstLoadError(query)}
				isEmpty={false}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={
					<div className="px-2 pb-2 md:px-3 md:pb-3">
						<SkeletonList className="h-16" count={1} />
					</div>
				}
			>
				{data ? <StrikeList data={data} name={name} onDone={onDone} /> : null}
			</QueryState>
		</Panel>
	);
}

function StrikeList({
	data,
	name,
	onDone,
}: {
	data: StrikesResponse;
	name: string;
	onDone: () => void;
}) {
	return (
		<>
			{data.hidden ? (
				<p className="px-4 pb-5 text-muted-foreground text-sm md:px-5">
					Strikes of staff are shown to higher ranks only.
				</p>
			) : null}
			{data.items.length === 0 && !data.hidden ? (
				<p className="px-4 pb-5 text-muted-foreground text-sm md:px-5">
					No strikes.
				</p>
			) : null}
			{data.items.length > 0 ? (
				<ul className="space-y-1.5 px-2 pb-2 md:px-3 md:pb-3">
					{data.items.map((strike) => (
						<StrikeRow
							key={strike.id}
							name={name}
							onDone={onDone}
							strike={strike}
						/>
					))}
				</ul>
			) : null}
		</>
	);
}

function StrikeRow({
	name,
	onDone,
	strike,
}: {
	name: string;
	onDone: () => void;
	strike: Strike;
}) {
	const state = strikeState(strike);
	return (
		<li className="space-y-2 rounded-lg bg-tint p-3">
			<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
				<div className="min-w-0 space-y-1">
					<p className="break-words">{strike.reason}</p>
					<p className="text-muted-foreground text-xs">
						{strike.givenBy ? (
							<>
								Given by{" "}
								<StaffName id={strike.givenBy.id} name={strike.givenBy.name} />
							</>
						) : (
							"Automatic"
						)}
						, {strikeOrigin(strike)}
						{strike.reviewId ? (
							<>
								{" "}
								(
								<Link
									className="underline underline-offset-4"
									href={`/admin/ban-reviews/${strike.reviewId}` as Route}
								>
									ban review
								</Link>
								)
							</>
						) : null}
					</p>
				</div>
				<div className="flex items-center gap-3 text-sm">
					<StatusPill tone={state.tone}>{state.label}</StatusPill>
					<StaffTime date={strike.createdAt} />
				</div>
			</div>
			{strike.evidence ? (
				<p className="whitespace-pre-wrap break-words text-sm">
					<span className="text-muted-foreground">Evidence: </span>
					{strike.evidence}
				</p>
			) : null}
			{strike.confirmedBy ? (
				<Decision
					by={strike.confirmedBy}
					reason={strike.confirmReason}
					text={
						strike.confirm === "declined"
							? "Permanent ban declined by"
							: "Permanent ban confirmed by"
					}
				/>
			) : null}
			{strike.removedAt && strike.removedBy ? (
				<Decision
					by={strike.removedBy}
					reason={strike.removeReason}
					text="Taken back by"
				/>
			) : null}
			<StrikeActions name={name} onDone={onDone} strike={strike} />
		</li>
	);
}

const StaffName = ({ id, name }: { id: string; name: string }) => (
	<Link
		className="font-medium underline-offset-4 hover:underline"
		href={staffPlayerHref(id)}
	>
		{name}
	</Link>
);

function Decision({
	by,
	reason,
	text,
}: {
	by: { id: string; name: string };
	reason: string | null;
	text: string;
}) {
	return (
		<p className="break-words text-sm">
			<span className="text-muted-foreground">{text} </span>
			<StaffName id={by.id} name={by.name} />
			{reason ? `: ${reason}` : null}
		</p>
	);
}

/** Take back, and the waiting permanent ban; nothing the viewer may not do. */
function StrikeActions({
	name,
	onDone,
	strike,
}: {
	name: string;
	onDone: () => void;
	strike: Strike;
}) {
	const remove = useMutation({
		mutationFn: (reason: string) =>
			api.post<StrikeRemovedResponse>(
				`/api/admin/strikes/${strike.id}/remove`,
				{ reason }
			),
		onError: (error) => toastError(error),
		onSuccess: (res) => {
			toast.success(
				res.unbanned
					? `Strike taken back and ${name}'s automatic ban lifted.`
					: "Strike taken back."
			);
			onDone();
		},
	});
	const decide = useMutation({
		mutationFn: (body: { ban: boolean; reason: string }) =>
			api.post<StrikeConfirmedResponse>(
				`/api/admin/strikes/${strike.id}/confirm`,
				body
			),
		onError: (error) => toastError(error),
		onSuccess: (res) => {
			toast.success(
				res.banned ? `${name} is banned for good.` : "Permanent ban declined."
			);
			onDone();
		},
	});
	if (!(strike.canRemove || strike.canConfirm)) {
		return null;
	}
	const busy = remove.isPending || decide.isPending;
	return (
		<div className="flex flex-wrap gap-2">
			{strike.canConfirm ? (
				<>
					<ReasonDialog
						confirmLabel="Ban for good"
						description="The strike limit is reached, but whoever gave the last strike only has rights on some servers. This bans the player on the site and every server, in your name."
						destructive
						onConfirm={(reason) => decide.mutateAsync({ ban: true, reason })}
						title={`Ban ${name} for good?`}
						trigger={<Button busy={busy} size="sm" variant="destructive" />}
					>
						Confirm permanent ban
					</ReasonDialog>
					<ReasonDialog
						confirmLabel="Decline"
						description="The strike still counts. The player keeps only the ban on the servers of whoever gave the strike."
						onConfirm={(reason) => decide.mutateAsync({ ban: false, reason })}
						title="Decline the permanent ban?"
						trigger={<Button busy={busy} size="sm" variant="outline" />}
					>
						Decline
					</ReasonDialog>
				</>
			) : null}
			{strike.canRemove ? (
				<ReasonDialog
					confirmLabel="Take back"
					description="The strike no longer counts, and an automatic ban that depended on it is lifted. Staff rights it took away do not come back by themselves."
					onConfirm={(reason) => remove.mutateAsync(reason)}
					title="Take this strike back?"
					trigger={<Button busy={busy} size="sm" variant="outline" />}
				>
					Take back
				</ReasonDialog>
			) : null}
		</div>
	);
}
