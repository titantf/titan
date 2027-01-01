"use client";

import type { ModerationResult } from "@hype/contracts/events";
import type { StaffEventRow } from "@hype/contracts/staff-events-news";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	ArrowRightIcon,
	CheckIcon,
	EllipsisIcon,
	PencilIcon,
	RotateCcwIcon,
	UserIcon,
	XIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { approvedText } from "./format";
import { RejectEventDialog } from "./reject-dialog";

export const EVENTS_KEY = ["admin", "events"] as const;

/**
 * What staff can do with one event: approve, reject or remove (with a
 * reason), restore, edit, open. Everything is in the row menu; the decision a
 * row waits for is also a button next to it on wider screens. The server says
 * what this viewer may edit or remove, so no control is shown that would fail.
 */
export function EventActions({ row }: { row: StaffEventRow }) {
	const queryClient = useQueryClient();
	const [rejecting, setRejecting] = useState(false);
	const refresh = () => queryClient.invalidateQueries({ queryKey: EVENTS_KEY });
	/** The list may be old: somebody else may have decided on the event. */
	const fail = (fallback: string) => (error: unknown) => {
		toast.error(error instanceof ApiError ? error.message : fallback);
		refresh();
	};
	const base = `/api/events/${row.id}`;
	const dates = row.series?.dates ?? 1;
	/** Then there is no first date to remove alone: the rest goes together. */
	const firstCancelled = row.series?.firstCancelled ?? false;
	const told = row.host ? " The host was told why." : "";

	const approve = useMutation({
		mutationFn: () =>
			api.post<ModerationResult>(`${base}/approve`, { version: row.version }),
		onError: fail("Could not approve the event"),
		onSuccess: (res) => {
			toast.success(approvedText(res.updated));
			refresh();
		},
	});
	const reject = useMutation({
		mutationFn: (input: { all: boolean; reason: string }) =>
			api.post<ModerationResult>(`${base}/delete`, {
				...input,
				waiting: row.pending,
			}),
		onError: fail("Could not remove the event"),
		onSuccess: (res) => {
			const done = row.pending ? "rejected" : "removed";
			const what =
				res.updated > 1 ? `${res.updated} dates ${done}.` : `Event ${done}.`;
			toast.success(`${what}${told}`);
			refresh();
		},
	});
	const restore = useMutation({
		mutationFn: () =>
			api.post<ModerationResult>(`${base}/restore`, { all: dates > 1 }),
		onError: fail("Could not restore the event"),
		onSuccess: (res) => {
			toast.success(
				res.updated > 1
					? `${res.updated} dates are back on the calendar`
					: "Event is back on the calendar"
			);
			refresh();
		},
	});

	const busy = approve.isPending || reject.isPending || restore.isPending;
	const canApprove = row.pending && !row.deleted;
	const removeLabel = row.pending ? "Reject" : "Remove";

	return (
		<div className="flex items-center justify-end gap-1">
			{canApprove ? (
				<Button
					busy={busy}
					className="hidden md:inline-flex"
					onClick={() => approve.mutate()}
					size="sm"
				>
					<CheckIcon aria-hidden /> Approve
				</Button>
			) : null}
			{canApprove && row.canRemove ? (
				<Button
					busy={busy}
					className="hidden md:inline-flex"
					onClick={() => setRejecting(true)}
					size="sm"
					variant="secondary"
				>
					<XIcon aria-hidden /> Reject
				</Button>
			) : null}
			{row.deleted ? (
				<Button
					busy={busy}
					className="hidden md:inline-flex"
					onClick={() => restore.mutate()}
					size="sm"
					variant="secondary"
				>
					<RotateCcwIcon aria-hidden /> Restore
				</Button>
			) : null}
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label={`Actions for ${row.title}`}
							busy={busy}
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon aria-hidden />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-52" phoneTitle="Actions">
					{canApprove ? (
						<DropdownMenuItem onClick={() => approve.mutate()}>
							<CheckIcon aria-hidden />
							{dates > 1 && !firstCancelled
								? `Approve all ${dates} dates`
								: "Approve"}
						</DropdownMenuItem>
					) : null}
					{row.deleted ? (
						<DropdownMenuItem onClick={() => restore.mutate()}>
							<RotateCcwIcon aria-hidden /> Restore
						</DropdownMenuItem>
					) : null}
					{row.canEdit && !row.deleted ? (
						<DropdownMenuItem
							render={<Link href={`/events/${row.id}/edit` as Route} />}
						>
							<PencilIcon aria-hidden /> Edit
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem
						render={<Link href={`/events/${row.id}` as Route} />}
					>
						<ArrowRightIcon aria-hidden /> Open on the site
					</DropdownMenuItem>
					{row.host ? (
						<DropdownMenuItem
							render={
								<Link
									href={`/admin/events?status=all&host=${row.host.id}` as Route}
								/>
							}
						>
							<UserIcon aria-hidden /> Events by this host
						</DropdownMenuItem>
					) : null}
					{row.canRemove ? (
						<DropdownMenuItem
							onClick={() => setRejecting(true)}
							variant="destructive"
						>
							<XIcon aria-hidden /> {removeLabel}
						</DropdownMenuItem>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
			<RejectEventDialog
				dates={firstCancelled ? 1 : dates}
				onConfirm={(reason, all) =>
					reject.mutateAsync({ all: all || firstCancelled, reason })
				}
				onOpenChange={setRejecting}
				open={rejecting}
				pending={row.pending}
				title={row.title}
			/>
		</div>
	);
}
