"use client";

import { Button } from "@hype/ui/components/button";

import { ConfirmButton } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel, formatDateTime } from "@/lib/format";

import {
	RECOVERY_WAIT_DAYS,
	recoveryDaysLeft,
	recoveryRemovesAt,
} from "./prompt-state";
import type { RecoveryRequest } from "./types";

/** The "lost my phone" request and what the player can do with it. */
export interface RecoveryActions {
	onCancel: () => void;
	onRequest: () => void;
	/** The request that is waiting, or null. */
	request: RecoveryRequest | null;
}

/** A request that is waiting: when it ends and how to stop it. */
export function RecoveryWaiting({
	request,
	now,
	onCancel,
}: {
	request: RecoveryRequest;
	now: number;
	onCancel: () => void;
}) {
	const days = recoveryDaysLeft(request.removesAt, now);
	return (
		<div className="bg-warning/10 space-y-3 rounded-xl p-3">
			<div className="space-y-1">
				<p className="text-sm font-medium">
					Two-step verification will be removed on{" "}
					{formatDateTime(request.removesAt)}
				</p>
				<p className="text-muted-foreground text-xs">
					That is in {countLabel(days, "day")}. Asked{" "}
					<RelativeTime date={request.requestedAt} /> from {request.from}.
					Support ticket {request.ticketId}.
				</p>
			</div>
			<p className="text-sm">
				Every device signed in to your account was told. Any of them can cancel
				it, and a correct code cancels it too.
			</p>
			<ConfirmButton
				confirmLabel="Cancel the request"
				description="Two-step verification stays on. The support ticket is closed."
				onConfirm={onCancel}
				title="Cancel the request?"
			>
				Cancel the request
			</ConfirmButton>
		</div>
	);
}

/**
 * The "Lost your phone?" path of the prompt: a backup code first; with none
 * left, a support request that removes two-step verification after a wait.
 */
export function LostPhone({
	context,
	recovery,
	now,
	onUseBackup,
	onBack,
}: {
	context: "sign-in" | "action";
	recovery: RecoveryActions;
	now: number;
	onUseBackup: () => void;
	onBack: () => void;
}) {
	return (
		<div className="space-y-4">
			<h3 className="text-base font-semibold">Lost your phone?</h3>
			{recovery.request ? (
				<>
					<RecoveryWaiting
						now={now}
						onCancel={recovery.onCancel}
						request={recovery.request}
					/>
					<p className="text-muted-foreground text-sm">
						{context === "sign-in"
							? "Until then you cannot sign in on this device. Found your phone? Go back and enter a code."
							: "Until then this action stays locked. Found your phone? Go back and enter a code."}
					</p>
				</>
			) : (
				<ol className="space-y-4">
					<li className="space-y-2">
						<p className="text-sm font-medium">1. Use a backup code</p>
						<p className="text-muted-foreground text-sm">
							You saved 10 of them when you turned this on. Each one works once.
							After that, turn two-step verification off and on again in
							Settings, Security to connect your new phone.
						</p>
						<Button onClick={onUseBackup} size="sm" variant="outline">
							Use a backup code
						</Button>
					</li>
					<li className="space-y-2">
						<p className="text-sm font-medium">2. No backup codes either</p>
						<p className="text-muted-foreground text-sm">
							Ask support to remove two-step verification. It is removed after{" "}
							{RECOVERY_WAIT_DAYS} days, not sooner. Every device signed in to
							your account, and your Discord if it is linked, is told at once
							and can cancel it, so a thief with your Steam account cannot do
							this quietly.{" "}
							{context === "sign-in"
								? "Until then you cannot sign in on this device."
								: "Until then this action stays locked."}
						</p>
						<ConfirmButton
							confirmLabel="Start the wait"
							description={`Two-step verification will be removed on ${formatDateTime(recoveryRemovesAt(now))}. A support ticket is opened for you. You can cancel any time before that.`}
							onConfirm={recovery.onRequest}
							title={`Start the ${RECOVERY_WAIT_DAYS}-day wait?`}
						>
							Ask support to remove it
						</ConfirmButton>
					</li>
				</ol>
			)}
			<Button
				className="px-0"
				onClick={onBack}
				size="sm"
				type="button"
				variant="link"
			>
				Back to the code
			</Button>
		</div>
	);
}
