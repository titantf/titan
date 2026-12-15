"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { PageResult } from "@hype/contracts/pagination";
import type { SantaEventView } from "@hype/contracts/secret-santa";
import type {
	SantaGrinchRow,
	SantaNumbers,
	SantaStaffOverview,
	SantaStaffThread,
} from "@hype/contracts/secret-santa-staff";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryView } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

import { utcDate } from "./format";
import {
	SAMPLE_GRINCHES,
	SAMPLE_OVERVIEW,
	SAMPLE_THREAD,
} from "./santa-sample";
import {
	CancelEvent,
	CreateEvent,
	MinimumEditor,
	ScheduleEditor,
} from "./staff-schedule";
import { SANTA_KEY } from "./use-santa";

const BASE = "/api/secret-santa/admin";
const STAFF_KEY = [...SANTA_KEY, "staff"] as const;

const NUMBER_LABELS: [keyof SantaNumbers, string][] = [
	["joined", "Signed up"],
	["confirmed", "Confirmed"],
	["dropped", "Not confirmed"],
	["matched", "Matched"],
	["wrapped", "Parcels wrapped"],
	["grinches", "Gave nothing"],
	["opened", "Parcels opened"],
	["returned", "Parcels returned"],
];

function Numbers({ numbers }: { numbers: SantaNumbers }) {
	return (
		<dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
			{NUMBER_LABELS.map(([key, label]) => (
				<div className="rounded-xl bg-tint p-3" key={key}>
					<dt className="text-muted-foreground text-xs">{label}</dt>
					<dd className="font-display font-extrabold text-3xl tabular-nums leading-none">
						<Num value={numbers[key]} />
					</dd>
				</div>
			))}
		</dl>
	);
}

/** Players banned for giving nothing; admins can lift a ban with a reason. */
function Grinches({ canLift }: { canLift: boolean }) {
	const client = useQueryClient();
	const [page, setPage] = useState(1);
	const list = useQuery({
		queryFn: () =>
			api.get<PageResult<SantaGrinchRow>>(`${BASE}/grinches`, {
				limit: 20,
				page,
			}),
		queryKey: [...STAFF_KEY, "grinches", page],
	});
	const lift = useMutation({
		mutationFn: ({ id, reason }: { id: string; reason: string }) =>
			api.post(`${BASE}/bans/${id}/lift`, { reason }),
		onSuccess: () => {
			toast.success("Ban lifted.");
			client.invalidateQueries({ queryKey: STAFF_KEY });
		},
	});
	return (
		<div className="space-y-2">
			<h3 className="font-semibold">Banned for giving nothing</h3>
			<QueryView
				data={list.data}
				empty={
					<p className="rounded-xl bg-tint p-3 text-muted-foreground text-sm">
						Nobody is banned from Secret Santa. Bans appear here when gift
						submissions close.
					</p>
				}
				error={list.error}
				isEmpty={(result) => result.items.length === 0}
				label="Loading the bans"
				loading={list.isPending}
				onRetry={list.refetch}
				sample={SAMPLE_GRINCHES}
			>
				{({ items }) => (
					<ul className="space-y-1.5">
						{items.map((row) => (
							<li
								className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-tint px-3 py-2"
								key={row.id}
							>
								<div className="min-w-0">
									<p className="truncate font-semibold">{row.name}</p>
									<p className="text-muted-foreground text-xs tabular-nums">
										{row.steamId}, {row.year} event, until {utcDate(row.until)}
									</p>
								</div>
								{row.liftedAt ? (
									<p className="text-muted-foreground text-sm">
										Lifted {formatDateTime(row.liftedAt)}: {row.liftReason}
									</p>
								) : null}
								{!row.liftedAt && canLift ? (
									<ReasonDialog
										confirmLabel="Lift ban"
										description={`${row.name} can join Secret Santa again. They still receive no gift from the ${row.year} event.`}
										onConfirm={(reason) => lift.mutate({ id: row.id, reason })}
										title={`Lift the Secret Santa ban of ${row.name}?`}
										trigger={
											<Button
												disabled={lift.isPending}
												size="sm"
												variant="outline"
											/>
										}
									>
										Lift ban
									</ReasonDialog>
								) : null}
							</li>
						))}
					</ul>
				)}
			</QueryView>
			{list.data && list.data.pages > 1 ? (
				<div className="flex items-center gap-3 text-sm">
					<Button
						disabled={page <= 1}
						onClick={() => setPage(page - 1)}
						size="sm"
						variant="outline"
					>
						Previous
					</Button>
					<span className="text-muted-foreground tabular-nums">
						Page {page} of {list.data.pages}
					</span>
					<Button
						disabled={page >= list.data.pages}
						onClick={() => setPage(page + 1)}
						size="sm"
						variant="outline"
					>
						Next
					</Button>
				</div>
			) : null}
		</div>
	);
}

/** A chat one of its members reported (the link in the report ticket). */
function ReportedThread({ threadId }: { threadId: string }) {
	const thread = useQuery({
		queryFn: () => api.get<SantaStaffThread>(`${BASE}/threads/${threadId}`),
		queryKey: [...STAFF_KEY, "thread", threadId],
		retry: false,
	});
	return (
		<div className="space-y-2">
			<h3 className="font-semibold">Reported chat</h3>
			<QueryView
				data={thread.data}
				empty={
					<p className="rounded-xl bg-tint p-3 text-muted-foreground text-sm">
						This chat has no messages.
					</p>
				}
				error={thread.error}
				errorTitle="Couldn't open this chat"
				isEmpty={(chat) => chat.items.length === 0}
				label="Opening the chat"
				loading={thread.isPending}
				onRetry={thread.refetch}
				sample={SAMPLE_THREAD}
			>
				{(chat) => (
					<div className="space-y-2">
						<p className="text-muted-foreground text-sm">
							Santa:{" "}
							<span className="font-semibold text-foreground">
								{chat.santa}
							</span>
							. Recipient:{" "}
							<span className="font-semibold text-foreground">
								{chat.recipient}
							</span>
							.
						</p>
						<ol className="space-y-1.5">
							{chat.items.map((m) => (
								<li className="rounded-xl bg-tint px-3 py-2" key={m.id}>
									<p className="text-muted-foreground text-xs">
										{m.author} ({m.from === "santa" ? "Santa" : "recipient"}),{" "}
										{formatDateTime(m.createdAt)}
									</p>
									<p className="whitespace-pre-wrap break-words">{m.text}</p>
								</li>
							))}
						</ol>
					</div>
				)}
			</QueryView>
		</div>
	);
}

/**
 * Staff tools, on the event page itself: numbers per stage and the grinch
 * list for moderators, lifting a ban for admins, the schedule, the minimum
 * and cancel for root.
 */
export function StaffPanel({
	event,
	threadId,
}: {
	event: SantaEventView | null;
	threadId: string | null;
}) {
	const { data: me } = useMe();
	const role = me?.user.role;
	const isRoot = hasRole(role, "root");
	const overview = useQuery({
		queryFn: () => api.get<SantaStaffOverview>(`${BASE}/overview`),
		queryKey: [...STAFF_KEY, "overview", event?.stage ?? "none"],
	});
	return (
		<section
			aria-labelledby="sd-staff"
			className="space-y-5 rounded-2xl bg-card p-4 sm:p-6"
		>
			<div>
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="sd-staff"
				>
					Staff
				</h2>
				<p className="mt-1 text-muted-foreground text-sm">
					Only staff see this part. Every change here is written to the staff
					log with your reason.
				</p>
			</div>
			{threadId ? <ReportedThread threadId={threadId} /> : null}
			<QueryView
				data={overview.data}
				empty={
					isRoot ? (
						<CreateEvent />
					) : (
						<p className="text-muted-foreground text-sm">
							There is no event. Root can create one.
						</p>
					)
				}
				error={overview.error}
				isEmpty={(value) => !value.event}
				label="Loading the event numbers"
				loading={overview.isPending}
				onRetry={overview.refetch}
				sample={SAMPLE_OVERVIEW}
			>
				{({ editable, event: current, numbers, seed }) => (
					<div className="space-y-5">
						{numbers ? <Numbers numbers={numbers} /> : null}
						{seed ? (
							<p className="break-all text-muted-foreground text-xs">
								Match seed (replays the draw): {seed}
							</p>
						) : null}
						{isRoot && current ? (
							<>
								<ScheduleEditor editable={editable} event={current} />
								<MinimumEditor event={current} />
							</>
						) : null}
					</div>
				)}
			</QueryView>
			<Grinches canLift={hasRole(role, "admin")} />
			{isRoot && event && event.stage !== "cancelled" ? (
				<CancelEvent event={event} />
			) : null}
		</section>
	);
}
