"use client";

import { hasRole } from "@hype/auth/role-rank";
import type {
	SponsorLineInput,
	StaffSponsorLine,
	StaffSponsorLines,
} from "@hype/contracts/sponsor-lines";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeDollarSignIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { firstLoadError, QueryState } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { Section, TableSkeleton } from "../shared";
import { SURFACE_LABELS } from "./draft";
import { SponsorLineForm } from "./form";
import { SPONSOR_STATES } from "./states";

const KEY = ["admin", "sponsor-lines"] as const;
const PATH = "/api/admin/sponsor-lines";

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
	onRemove: (reason: string) => unknown;
}) {
	const { label, tone } = SPONSOR_STATES[line.state];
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
							busy={busy}
							className="h-10 px-4"
							confirmLabel="Approve"
							description={`Players read: "Sponsor ${line.sponsor}: ${line.text}" with a link to ${line.href}. Check the link and the content rules first.`}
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
						busy={busy}
						className="h-10 px-4"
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
								busy={busy}
								className="h-10 px-4"
								variant="outline"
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
	/** The row as the server answered it, before the list reloads. */
	const answered = (line: StaffSponsorLine, message: string) => {
		changeLists<StaffSponsorLine>(
			queryClient,
			KEY,
			(row) => row.id === line.id,
			() => line
		);
		done(message);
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
		onSuccess: (line) =>
			answered(line, "Approved. It shows between its two dates."),
	});
	const remove = useMutation({
		mutationFn: ({ id, reason }: { id: string; reason: string }) =>
			api.post<StaffSponsorLine>(`${PATH}/${id}/remove`, { reason }),
		onError: failed,
		onSuccess: (line) => answered(line, "Removed. It no longer shows."),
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
					<EmptyState
						hint="Nothing shows in chat until a sponsor orders a line."
						icon={BadgeDollarSignIcon}
						title="No sponsor lines"
					/>
				}
				error={firstLoadError(query)}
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
							onRemove={(reason) => remove.mutateAsync({ id: line.id, reason })}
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
					onSave={(input, saved) =>
						save.mutate(
							{
								id: editing?.id,
								input: { ...input, revision: editing?.revision },
							},
							{ onSuccess: saved }
						)
					}
				/>
			) : null}
		</Section>
	);
}
