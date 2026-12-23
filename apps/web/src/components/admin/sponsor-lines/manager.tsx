"use client";

import { hasRole } from "@hype/auth/role-rank";
import type {
	SponsorLineInput,
	SponsorLineState,
	StaffSponsorLine,
	StaffSponsorLines,
} from "@hype/contracts/sponsor-lines";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useState } from "react";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { ConfirmButton } from "@/components/core/confirm-button";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryState } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { Section, TableSkeleton } from "../shared";
import { SURFACE_LABELS } from "./draft";
import { SponsorLineForm } from "./form";

const KEY = ["admin", "sponsor-lines"] as const;
const PATH = "/api/admin/sponsor-lines";

const STATES: Record<SponsorLineState, { label: string; tone: Tone }> = {
	ended: { label: "Ended", tone: "neutral" },
	live: { label: "Showing now", tone: "good" },
	pending: { label: "Waits for approval", tone: "wait" },
	removed: { label: "Removed", tone: "bad" },
	scheduled: { label: "Approved, not started", tone: "accent" },
};

function LineRow({
	busy,
	canApprove,
	line,
	onApprove,
	onEdit,
	onRemove,
}: {
	busy: boolean;
	canApprove: boolean;
	line: StaffSponsorLine;
	onApprove: () => void;
	onEdit: () => void;
	onRemove: (reason: string) => void;
}) {
	const { label, tone } = STATES[line.state];
	return (
		<li className="grid gap-3 rounded-2xl bg-card p-4">
			<div className="flex flex-wrap items-center gap-2">
				<h3 className="font-medium text-sm">{line.sponsor}</h3>
				<StatusPill tone={tone}>{label}</StatusPill>
				<span className="text-muted-foreground text-xs">
					{line.surfaces.map((s) => SURFACE_LABELS[s]).join(", ")}
				</span>
			</div>
			<p className="break-words text-sm">
				{line.text}{" "}
				<a
					className="break-all text-brand-text underline-offset-2 hover:underline"
					href={line.href}
					rel="noopener noreferrer"
					target="_blank"
				>
					{line.href}
				</a>
			</p>
			<div className="space-y-1 break-words text-muted-foreground text-xs">
				<p>
					{formatViewerDateTime(line.startsAt)} to{" "}
					{formatViewerDateTime(line.endsAt)}
				</p>
				<p>Price: {line.price}</p>
				{line.note ? <p>Note: {line.note}</p> : null}
				{line.removedReason ? <p>Removed: {line.removedReason}</p> : null}
			</div>
			{line.state === "removed" ? null : (
				<div className="flex flex-wrap items-center gap-2">
					{line.state === "pending" && canApprove ? (
						<ConfirmButton
							className="h-10 px-4"
							confirmLabel="Approve"
							description={`Players read: "Sponsor ${line.sponsor}: ${line.text}" with a link to ${line.href}. Check the link and the content rules first.`}
							disabled={busy}
							label={`Approve ${line.sponsor}`}
							onConfirm={onApprove}
							title={`Show the line of ${line.sponsor}?`}
							variant="default"
						>
							Approve
						</ConfirmButton>
					) : null}
					<Button
						aria-label={`Edit ${line.sponsor}`}
						className="h-10 px-4"
						disabled={busy}
						onClick={onEdit}
						variant="secondary"
					>
						Edit
					</Button>
					<ReasonDialog
						confirmLabel="Remove"
						description="It stops showing for good. The booking stays in this list."
						destructive
						onConfirm={onRemove}
						title={`Remove the line of ${line.sponsor}?`}
						trigger={
							<Button
								aria-label={`Remove ${line.sponsor}`}
								className="h-10 px-4"
								disabled={busy}
								variant="ghost"
							/>
						}
					>
						Remove
					</ReasonDialog>
				</div>
			)}
		</li>
	);
}

/** Every sponsor line, newest first, with book, change, approve and remove. */
export function SponsorLinesManager() {
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	/** The line in the form, "new" for an empty form, null while it is shut. */
	const [open, setOpen] = useState<StaffSponsorLine | "new" | null>(null);
	const query = useQuery({
		queryFn: () => api.get<StaffSponsorLines>(PATH),
		queryKey: KEY,
	});
	const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
	const done = (message: string) => {
		toast.success(message);
		refresh();
	};
	const failed = (error: unknown) => {
		toast.error(errorMessage(error));
		// Someone else may have changed or removed the line.
		refresh();
	};
	const save = useMutation({
		mutationFn: ({ id, input }: { id?: string; input: SponsorLineInput }) =>
			id
				? api.put<StaffSponsorLine>(`${PATH}/${id}`, input)
				: api.post<StaffSponsorLine>(PATH, input),
		onError: failed,
		onSuccess: () => {
			setOpen(null);
			done("Saved. It shows after an admin approves it.");
		},
	});
	const approve = useMutation({
		mutationFn: ({ id, revision }: StaffSponsorLine) =>
			api.post<StaffSponsorLine>(`${PATH}/${id}/approve`, { revision }),
		onError: failed,
		onSuccess: () => done("Approved. It shows between its two dates."),
	});
	const remove = useMutation({
		mutationFn: ({ id, reason }: { id: string; reason: string }) =>
			api.post<StaffSponsorLine>(`${PATH}/${id}/remove`, { reason }),
		onError: failed,
		onSuccess: () => done("Removed. It no longer shows."),
	});
	const items = query.data?.items ?? [];
	const editing = open === "new" || open === null ? undefined : open;
	return (
		<Section
			actions={
				<Button className="h-10 px-4" onClick={() => setOpen("new")}>
					<PlusIcon /> Book a line
				</Button>
			}
			description="Newest first. Several lines at once take turns of 15 minutes."
			title="Bookings"
		>
			<QueryState
				empty={
					<Empty>
						<EmptyHeader>
							<EmptyTitle>No sponsor lines</EmptyTitle>
							<EmptyDescription>
								Nothing shows in chat until a sponsor orders a line.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={query.error}
				errorTitle="Couldn't load the sponsor lines"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<TableSkeleton />}
			>
				<ul className="grid gap-2">
					{items.map((line) => (
						<LineRow
							busy={approve.isPending || remove.isPending}
							canApprove={hasRole(me?.user.role, "admin")}
							key={line.id}
							line={line}
							onApprove={() => approve.mutate(line)}
							onEdit={() => setOpen(line)}
							onRemove={(reason) => remove.mutate({ id: line.id, reason })}
						/>
					))}
				</ul>
			</QueryState>
			{open ? (
				<SponsorLineForm
					busy={save.isPending}
					key={editing?.id ?? "new"}
					line={editing}
					onClose={() => setOpen(null)}
					onSave={(input) => save.mutate({ id: editing?.id, input })}
				/>
			) : null}
		</Section>
	);
}
