"use client";

import type {
	TradeBanDoneResponse,
	TradeBanView,
} from "@hype/contracts/trade-bans";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";

import { staffPlayerHref } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { AnswerAppealDialog } from "./answer-appeal-dialog";
import { tradeBanState } from "./trade-ban-format";

type Staff = TradeBanView["givenBy"];

/**
 * One trade ban for staff: why, how long, who gave it, the appeal with its
 * answer, and what the viewer may do. On a player's page and in the list.
 */
export function TradeBanDetails({
	ban,
	onDone,
}: {
	ban: TradeBanView;
	onDone: () => void;
}) {
	const state = tradeBanState(ban);
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
				<div className="min-w-0 space-y-1">
					<p className="break-words">{ban.reason}</p>
					<p className="text-muted-foreground text-xs">
						Given by <StaffName person={ban.givenBy} />,{" "}
						{ban.expiresAt ? (
							<>
								{ban.active ? "until" : "was until"}{" "}
								<StaffTime date={ban.expiresAt} line relative={false} />
							</>
						) : (
							"no end date"
						)}
					</p>
				</div>
				<div className="flex items-center gap-3 text-sm">
					<StatusPill tone={state.tone}>{state.label}</StatusPill>
					<StaffTime date={ban.createdAt} />
				</div>
			</div>
			<Appeal ban={ban} />
			{ban.liftedAt && ban.appeal?.answer !== ban.liftReason ? (
				<p className="break-words text-sm">
					<span className="text-muted-foreground">Lifted by </span>
					<StaffName person={ban.liftedBy} />
					{ban.liftReason ? `: ${ban.liftReason}` : null}
				</p>
			) : null}
			{ban.canDecide ? <TradeBanActions ban={ban} onDone={onDone} /> : null}
		</div>
	);
}

const StaffName = ({ person }: { person: Staff }) =>
	person ? (
		<Link
			className="font-medium underline-offset-4 hover:underline"
			href={staffPlayerHref(person.id)}
		>
			{person.name}
		</Link>
	) : (
		"staff"
	);

function Appeal({ ban }: { ban: TradeBanView }) {
	const { appeal } = ban;
	if (!appeal) {
		return null;
	}
	return (
		<div className="space-y-1 text-sm">
			<p className="whitespace-pre-wrap break-words">
				<span className="text-muted-foreground">Appeal: </span>
				{appeal.message}
			</p>
			{appeal.status === "open" ? null : (
				<p className="whitespace-pre-wrap break-words">
					<span className="text-muted-foreground">
						{appeal.status === "accepted" ? "Accepted by " : "Declined by "}
					</span>
					<StaffName person={appeal.decidedBy} />
					{appeal.answer ? `: ${appeal.answer}` : null}
				</p>
			)}
		</div>
	);
}

function TradeBanActions({
	ban,
	onDone,
}: {
	ban: TradeBanView;
	onDone: () => void;
}) {
	const attempt = useAttemptKey();
	const lift = useMutation({
		mutationFn: (reason: string) => {
			const body = { reason };
			return api.post<TradeBanDoneResponse>(
				`/api/admin/trade-bans/${ban.id}/lift`,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			);
		},
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: () => {
			attempt.reset();
			toast.success("Trade ban lifted.");
			onDone();
		},
	});
	return (
		<div className="flex flex-wrap gap-2">
			{ban.appeal?.status === "open" ? (
				<>
					<AnswerAppealDialog accept banId={ban.id} onDone={onDone} />
					<AnswerAppealDialog accept={false} banId={ban.id} onDone={onDone} />
				</>
			) : (
				<ReasonDialog
					confirmLabel="Lift trade ban"
					description="The player can trade again at once and gets a notification. The reason is for staff only."
					onConfirm={(reason) => lift.mutateAsync(reason)}
					title="Lift this trade ban?"
					trigger={<Button busy={lift.isPending} size="sm" variant="outline" />}
				>
					Lift
				</ReasonDialog>
			)}
		</div>
	);
}
