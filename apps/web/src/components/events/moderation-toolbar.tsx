"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import {
	CheckIcon,
	PencilIcon,
	RotateCcwIcon,
	Trash2Icon,
	XIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDialogAnswer } from "@/hooks/use-dialog-answer";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { EventDetail } from "./types";

type Action =
	| { kind: "delete"; all: boolean; reason: string }
	| { kind: "restore"; all: boolean }
	| { kind: "approve" };

const SUCCESS: Record<Action["kind"], string> = {
	approve: "Event approved",
	delete: "Event deleted",
	restore: "Event restored",
};

function ReasonDialog({
	title,
	description,
	trigger,
	recurring,
	pending,
	reasonRequired,
	onSubmit,
}: {
	title: string;
	description: string;
	/** Content of the (small, destructive) trigger button. */
	trigger: React.ReactNode;
	recurring: boolean;
	pending: boolean;
	/**
	 * Staff acting on someone else's event must say why (the API refuses
	 * fewer than 3 characters); a host deleting their own event need not.
	 */
	reasonRequired: boolean;
	onSubmit: (reason: string, all: boolean) => Promise<unknown>;
}) {
	const [reason, setReason] = useState("");
	const [open, setOpen] = useState(false);
	const [missing, setMissing] = useState(false);
	const { busy, forget, wait } = useDialogAnswer();
	const change = (next: boolean) => {
		setOpen(next);
		if (!next) {
			forget();
		}
	};
	const submit = (all: boolean) => {
		if (reasonRequired && reason.trim().length < 3) {
			setMissing(true);
			return;
		}
		wait(onSubmit(reason, all), () => change(false));
	};
	return (
		<Dialog
			onOpenChange={(next) => {
				// While it is sent it stays: a refused request keeps the reason.
				if (next || !busy) {
					change(next);
				}
			}}
			open={open}
		>
			<DialogTrigger render={<Button size="sm" variant="destructive" />}>
				{trigger}
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				<Textarea
					aria-describedby={missing ? "event-reason-error" : undefined}
					aria-invalid={missing || undefined}
					aria-label="Reason"
					maxLength={1000}
					onChange={(e) => {
						setReason(e.target.value);
						setMissing(false);
					}}
					placeholder={reasonRequired ? "Reason (the host reads it)" : "Reason"}
					rows={4}
					value={reason}
				/>
				{missing ? (
					<p
						className="text-destructive text-sm"
						id="event-reason-error"
						role="alert"
					>
						Give a reason of at least 3 characters. The host is told why.
					</p>
				) : null}
				<DialogFooter>
					{recurring ? (
						<Button
							busy={pending}
							onClick={() => submit(true)}
							variant="destructive"
						>
							Delete all
						</Button>
					) : null}
					<Button
						busy={pending}
						onClick={() => submit(false)}
						variant="destructive"
					>
						Delete
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** Edit / Approve / Reject / Delete / Restore controls on the event page. */
export function ModerationToolbar({ detail }: { detail: EventDetail }) {
	const router = useRouter();
	const { event, permissions } = detail;
	const { recurring } = event;
	const mutation = useMutation({
		mutationFn: (action: Action) => {
			const base = `/api/events/${event.id}`;
			switch (action.kind) {
				case "approve":
					return api.post(`${base}/approve`, { version: event.version });
				case "restore":
					return api.post(`${base}/restore`, { all: action.all });
				default:
					return api.post(`${base}/delete`, {
						all: action.all,
						reason: action.reason,
						waiting: event.pending,
					});
			}
		},
		onError: (error) => {
			toast.error(error instanceof ApiError ? error.message : "Action failed");
			// Somebody else may have decided on the event meanwhile.
			router.refresh();
		},
		onSuccess: (_res, action) => {
			toast.success(SUCCESS[action.kind]);
			router.refresh();
		},
	});
	const canDelete = permissions.canModerate || permissions.isHost;
	// Staff removing someone else's event must give a reason (the host is told).
	const mustExplain = permissions.canModerate && !permissions.isHost;
	const oneDate = event.guild
		? "The guild no longer sees it. This can't be undone."
		: `This hides the event from the calendar.${mustExplain ? "" : " Gems paid to create it do not come back."}`;
	if (!(permissions.canEdit || canDelete)) {
		return null;
	}
	return (
		<div className="flex flex-wrap gap-1.5">
			{permissions.canEdit && !event.deleted ? (
				<Link
					className={buttonVariants({ size: "sm", variant: "outline" })}
					href={`/events/${event.id}/edit`}
				>
					<PencilIcon /> Edit
				</Link>
			) : null}
			{permissions.canModerate && event.deleted && !event.guild ? (
				<>
					<Button
						busy={mutation.isPending}
						onClick={() => mutation.mutate({ all: false, kind: "restore" })}
						size="sm"
						variant="outline"
					>
						<RotateCcwIcon /> Restore
					</Button>
					{recurring ? (
						<Button
							busy={mutation.isPending}
							onClick={() => mutation.mutate({ all: true, kind: "restore" })}
							size="sm"
							variant="outline"
						>
							<RotateCcwIcon /> Restore All
						</Button>
					) : null}
				</>
			) : null}
			{permissions.canModerate && event.pending && !event.deleted ? (
				<>
					<Button
						busy={mutation.isPending}
						onClick={() => mutation.mutate({ kind: "approve" })}
						size="sm"
					>
						<CheckIcon /> Approve
					</Button>
					<ReasonDialog
						description="The host is told why. If they paid gems to create the event, they get them back."
						onSubmit={(reason, all) =>
							mutation.mutateAsync({ all, kind: "delete", reason })
						}
						pending={mutation.isPending}
						reasonRequired={mustExplain}
						recurring={recurring}
						title="Reject event"
						trigger={
							<>
								<XIcon /> Reject
							</>
						}
					/>
				</>
			) : null}
			{canDelete &&
			!event.deleted &&
			!(permissions.canModerate && event.pending) ? (
				<ReasonDialog
					description={
						recurring
							? "Delete only this occurrence, or every occurrence of the series."
							: oneDate
					}
					onSubmit={(reason, all) =>
						mutation.mutateAsync({ all, kind: "delete", reason })
					}
					pending={mutation.isPending}
					reasonRequired={mustExplain}
					recurring={recurring}
					title="Delete event"
					trigger={
						<>
							<Trash2Icon /> Delete
						</>
					}
				/>
			) : null}
		</div>
	);
}
