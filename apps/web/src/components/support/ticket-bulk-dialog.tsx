"use client";

// Confirms one bulk action on support tickets (#785) and runs it through
// POST /api/support/admin/tickets/bulk. The server checks each ticket again
// and answers with what it changed and what it skipped, and why.
import {
	normalizeTicketTag,
	TICKET_BULK_STATUSES,
	TICKET_PRIORITIES,
	TICKET_PRIORITY_LABELS,
	TICKET_TAG_MAX,
	TICKET_TAG_MAX_LENGTH,
	type TicketAssignee,
	type TicketBulkAction,
	type TicketBulkInput,
	type TicketBulkResult,
	type TicketBulkStatus,
	type TicketBulkTarget,
	type TicketPriority,
} from "@hype/contracts/support-bulk";
import { TICKET_STATUS_FILTER_LABELS } from "@hype/contracts/support-queues";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { SimpleSelect } from "@/components/admin/simple-select";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";
import { bulkReady, NOBODY } from "./ticket-bulk-ready";

const BULK_API = "/api/support/admin/tickets/bulk";
const ASSIGNEES_API = "/api/support/admin/tickets/assignees";

interface ActionCopy {
	confirm: (n: string) => string;
	destructive?: boolean;
	/** "Closed 3 tickets." */
	done: string;
	says: string;
	title: string;
}

const TICKET_BULK_COPY: Record<TicketBulkAction, ActionCopy> = {
	assign: {
		confirm: (n) => `Assign ${n}`,
		done: "Assigned",
		says: "The staff member shows on each ticket in the list. Pick Nobody to take them off.",
		title: "Assign tickets",
	},
	close: {
		confirm: (n) => `Close ${n}`,
		done: "Closed",
		says: "Each player is told their ticket was closed.",
		title: "Close tickets",
	},
	delete: {
		confirm: (n) => `Delete ${n}`,
		destructive: true,
		done: "Deleted",
		says: "The tickets, their replies and attachments are removed for good and cannot be brought back. Tickets linked to a report, application, order or ban review are kept; close those instead.",
		title: "Delete tickets",
	},
	priority: {
		confirm: (n) => `Set priority on ${n}`,
		done: "Changed the priority of",
		says: "High and urgent tickets are marked in the list.",
		title: "Set priority",
	},
	reopen: {
		confirm: (n) => `Reopen ${n}`,
		done: "Reopened",
		says: "The tickets go back into the open queue.",
		title: "Reopen tickets",
	},
	status: {
		confirm: (n) => `Set status on ${n}`,
		done: "Changed the status of",
		says: "Closed tickets are skipped; reopen them first.",
		title: "Set status",
	},
	tag: {
		confirm: (n) => `Tag ${n}`,
		done: "Tagged",
		says: `Tags are short words, shown on each ticket in the list. A ticket holds at most ${TICKET_TAG_MAX}.`,
		title: "Add a tag",
	},
};

const resultText = (verb: string, result: TicketBulkResult): string => {
	const done = `${verb} ${countLabel(result.changed.length, "ticket")}.`;
	if (result.skipped.length === 0) {
		return done;
	}
	const why = new Map<string, number>();
	for (const s of result.skipped) {
		why.set(s.why, (why.get(s.why) ?? 0) + 1);
	}
	const reasons = [...why].map(([w, n]) => `${n} ${w}`).join(", ");
	return `${done} Skipped ${result.skipped.length}: ${reasons}.`;
};

function AssigneeField({
	value,
	onChange,
}: {
	value: string;
	onChange: (id: string) => void;
}) {
	const staff = useQuery({
		queryFn: () => api.get<{ items: TicketAssignee[] }>(ASSIGNEES_API),
		queryKey: ["support", "ticket-assignees"],
		staleTime: 60_000,
	});
	const options = [
		{ label: "Pick a staff member", value: "" },
		{ label: "Nobody", value: NOBODY },
		...(staff.data?.items ?? []).map((s) => ({ label: s.name, value: s.id })),
	];
	return (
		<Field>
			<FieldLabel htmlFor="bulk-assignee">Staff member</FieldLabel>
			<SimpleSelect
				className="w-full"
				id="bulk-assignee"
				onChange={onChange}
				options={options}
				value={value}
			/>
			<FieldDescription>
				{staff.isError
					? errorMessage(staff.error, "Could not load the staff list")
					: null}
				{staff.isPending ? "Loading the staff list..." : null}
			</FieldDescription>
		</Field>
	);
}

/** One bulk action on `count` tickets (`target` says which). */
export function TicketBulkDialog({
	action,
	count,
	target,
	onClose,
	onDone,
}: {
	action: TicketBulkAction;
	count: number;
	target: TicketBulkTarget;
	onClose: () => void;
	onDone: () => void;
}) {
	const copy = TICKET_BULK_COPY[action];
	const [assignee, setAssignee] = useState("");
	const [priority, setPriority] = useState<TicketPriority>("high");
	const [status, setStatus] = useState<TicketBulkStatus>("needs-reply");
	const [rawTag, setRawTag] = useState("");
	const tag = normalizeTicketTag(rawTag);

	const body = (): TicketBulkInput => {
		switch (action) {
			case "assign":
				return {
					...target,
					action,
					assigneeId: assignee === NOBODY ? null : assignee,
				};
			case "priority":
				return { ...target, action, priority };
			case "status":
				return { ...target, action, status };
			case "tag":
				return { ...target, action, tag: tag ?? "" };
			default:
				return { ...target, action };
		}
	};
	const run = useMutation({
		mutationFn: () => api.post<TicketBulkResult>(BULK_API, body()),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not change the tickets")),
		onSuccess: (result) => {
			const nobody = action === "assign" && assignee === NOBODY;
			const text = resultText(nobody ? "Unassigned" : copy.done, result);
			if (result.changed.length > 0) {
				toast.success(text);
			} else {
				toast.info(text);
			}
			onDone();
			onClose();
		},
	});
	const ready = bulkReady(action, { assignee, tag });

	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-md">
				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						if (ready && !run.isPending) {
							run.mutate();
						}
					}}
				>
					<DialogHeader>
						<DialogTitle>{copy.title}</DialogTitle>
						<DialogDescription>
							{copy.says} Each ticket gets its own entry in the audit log.
						</DialogDescription>
					</DialogHeader>
					{action === "assign" ? (
						<AssigneeField onChange={setAssignee} value={assignee} />
					) : null}
					{action === "priority" ? (
						<Field>
							<FieldLabel htmlFor="bulk-priority">Priority</FieldLabel>
							<SimpleSelect
								className="w-full"
								id="bulk-priority"
								onChange={setPriority}
								options={TICKET_PRIORITIES.map((p) => ({
									label: TICKET_PRIORITY_LABELS[p],
									value: p,
								}))}
								value={priority}
							/>
						</Field>
					) : null}
					{action === "status" ? (
						<Field>
							<FieldLabel htmlFor="bulk-status">Status</FieldLabel>
							<SimpleSelect
								className="w-full"
								id="bulk-status"
								onChange={setStatus}
								options={TICKET_BULK_STATUSES.map((s) => ({
									label: TICKET_STATUS_FILTER_LABELS[s],
									value: s,
								}))}
								value={status}
							/>
						</Field>
					) : null}
					{action === "tag" ? (
						<Field>
							<FieldLabel htmlFor="bulk-tag">Tag</FieldLabel>
							<Input
								autoComplete="off"
								id="bulk-tag"
								maxLength={TICKET_TAG_MAX_LENGTH * 2}
								onChange={(e) => setRawTag(e.target.value)}
								placeholder="refund"
								value={rawTag}
							/>
							<FieldDescription>
								{tag && tag !== rawTag ? `Saved as "${tag}".` : null}
								{rawTag.trim() && !tag ? "Use letters or numbers." : null}
							</FieldDescription>
						</Field>
					) : null}
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Cancel
						</Button>
						<Button
							busy={run.isPending}
							disabled={!ready}
							type="submit"
							variant={copy.destructive ? "destructive" : "default"}
						>
							{copy.confirm(countLabel(count, "ticket"))}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
