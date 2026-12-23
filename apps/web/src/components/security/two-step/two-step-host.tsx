"use client";

import {
	type ConfirmReason,
	TWO_STEP_QUIET_MINUTES,
} from "@hype/contracts/two-step";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useState, useSyncExternalStore } from "react";

import { useInvalidateMe } from "@/hooks/use-me";
import { useHoldWindows } from "@/lib/hold-windows";
import {
	type ConfirmRequest,
	currentConfirm,
	subscribeConfirm,
} from "@/lib/two-step-confirm";

import { ConfirmForm } from "./confirm-form";
import { SetupPrompt } from "./setup-prompt";

const WHY: Record<ConfirmReason, string> = {
	always: "This action asks every time.",
	critical: `Important staff actions ask first. After this they stay quiet for ${TWO_STEP_QUIET_MINUTES} minutes.`,
	session: "Staff tools open after your second step, once per sign-in.",
};

const nothing = () => null;

/**
 * The one dialog of two-step sign-in (#484), a drawer on a phone: "Confirm
 * it's you", or the way to set it up. The api client asks through
 * lib/two-step-confirm.ts and sends the refused request again after a yes, so
 * no page has to know about it.
 */
export function TwoStepHost() {
	const request = useSyncExternalStore(
		subscribeConfirm,
		currentConfirm,
		nothing
	);
	useHoldWindows(request !== null);
	// The last question stays drawn while the dialog closes.
	const [shown, setShown] = useState<ConfirmRequest | null>(null);
	if (request && request !== shown) {
		setShown(request);
	}
	const invalidateMe = useInvalidateMe();
	const details = shown?.details ?? null;
	const confirmed = () => {
		shown?.settle(true);
		invalidateMe().catch(() => undefined);
	};
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					request?.settle(false);
				}
			}}
			open={request !== null}
		>
			{shown ? (
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{details ? "Confirm it's you" : "Set up two-step sign-in first"}
						</DialogTitle>
						<DialogDescription>
							{details
								? WHY[details.reason]
								: "Staff tools need a second step after Steam: an authenticator app or a passkey."}
						</DialogDescription>
					</DialogHeader>
					{details ? (
						<ConfirmForm
							action={details.action}
							key={shown.id}
							methods={details.methods}
							onConfirmed={confirmed}
						/>
					) : (
						<SetupPrompt key={shown.id} onDone={confirmed} />
					)}
				</DialogContent>
			) : null}
		</Dialog>
	);
}
