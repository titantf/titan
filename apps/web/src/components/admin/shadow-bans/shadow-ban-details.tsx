"use client";

import type {
	ShadowBanDoneResponse,
	ShadowBanView,
} from "@hype/contracts/shadow-bans";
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

/** One shadow ban for staff: why, until when, who gave it, and lifting it. */
export function ShadowBanDetails({
	ban,
	onDone,
}: {
	ban: ShadowBanView;
	onDone: () => void;
}) {
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
				<div className="min-w-0 space-y-1">
					<p className="break-words">{ban.reason}</p>
					<p className="text-muted-foreground text-xs">
						Given by <StaffName person={ban.givenBy} />,{" "}
						{ban.active ? "until" : "was until"}{" "}
						<StaffTime date={ban.expiresAt} line relative={false} />
					</p>
				</div>
				<div className="flex items-center gap-3 text-sm">
					<StatusPill tone={ban.active ? "bad" : "neutral"}>
						{stateOf(ban)}
					</StatusPill>
					<StaffTime date={ban.createdAt} />
				</div>
			</div>
			{ban.liftedAt ? (
				<p className="break-words text-sm">
					<span className="text-muted-foreground">Lifted by </span>
					<StaffName person={ban.liftedBy} />
					{ban.liftReason ? `: ${ban.liftReason}` : null}
				</p>
			) : null}
			{ban.canDecide ? <LiftButton banId={ban.id} onDone={onDone} /> : null}
		</div>
	);
}

function stateOf(ban: ShadowBanView): string {
	if (ban.liftedAt) {
		return "Lifted";
	}
	return ban.active ? "In force" : "Ended";
}

const StaffName = ({ person }: { person: ShadowBanView["givenBy"] }) =>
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

function LiftButton({ banId, onDone }: { banId: string; onDone: () => void }) {
	const attempt = useAttemptKey();
	const lift = useMutation({
		mutationFn: (reason: string) => {
			const body = { reason };
			return api.post<ShadowBanDoneResponse>(
				`/api/admin/shadow-bans/${banId}/lift`,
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
			toast.success("Shadow ban lifted.");
			onDone();
		},
	});
	return (
		<ReasonDialog
			confirmLabel="Lift shadow ban"
			description="The player deals and takes normal damage again at once. They aren't told, and the reason is for staff only."
			onConfirm={(reason) => lift.mutateAsync(reason)}
			title="Lift this shadow ban?"
			trigger={<Button busy={lift.isPending} size="sm" variant="outline" />}
		>
			Lift
		</ReasonDialog>
	);
}
