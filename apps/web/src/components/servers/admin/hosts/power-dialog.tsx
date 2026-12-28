"use client";

import {
	type HostChange,
	isStoppingAction,
	mayHavePlayers,
	POWER_LABELS,
	type PowerAction,
	type PowerState,
} from "@hype/contracts/staff-server-hosts";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { hostApi, useRefreshHost } from "./host-queries";
import { playersRefusal, reasonTooShort, StopReason } from "./stop-reason";

const REASON_ID = "power-reason";

const WHAT: Record<PowerAction, string> = {
	kill: "The game stops at once, without saving. Use it only when Stop does not work.",
	restart: "The game stops and starts again.",
	start: "The game starts.",
	stop: "The game stops until someone starts it again.",
};

/** Where the action goes when it is not the staff route. */
export interface PowerRoute {
	api: string;
	/** Who reads the reason. */
	note: string;
	/** Reads the status again. */
	onSent: () => void;
}

/**
 * Asks before a power action; with players on, or when nobody can say how
 * many, it needs a reason.
 */
export function PowerDialog({
	action,
	id,
	name,
	onClose,
	players,
	power: route,
	state,
}: {
	action: PowerAction | null;
	id: string;
	name: string;
	onClose: () => void;
	/** Null: unknown. */
	players: number | null;
	power?: PowerRoute;
	state: PowerState | null;
}) {
	const refresh = useRefreshHost(id);
	const [reason, setReason] = useState("");
	const forced =
		action !== null &&
		isStoppingAction(action) &&
		mayHavePlayers(players, state);
	const short = forced && reasonTooShort(reason);
	const readStatus = () => {
		if (route) {
			route.onSent();
		} else {
			refresh("status");
		}
	};
	const power = useMutation({
		mutationFn: (next: PowerAction) =>
			api.post<HostChange>(route?.api ?? hostApi(id, "/power"), {
				action: next,
				force: forced,
				reason: reason.trim(),
			}),
		onError: (error) => {
			toast.error(errorMessage(error, "The server did not take it"));
			if (playersRefusal(error)) {
				readStatus();
			}
		},
		onSuccess: ({ pending }, next) => {
			toast.success(
				pending
					? `${POWER_LABELS[next]}: ${name} is still working on it`
					: `${POWER_LABELS[next]}: sent to ${name}`
			);
			setReason("");
			onClose();
			readStatus();
		},
	});
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open={action !== null}
		>
			<DialogContent className="sm:max-w-md">
				{action ? (
					<form
						className="space-y-4"
						noValidate
						onSubmit={(e) => {
							e.preventDefault();
							if (!short) {
								power.mutate(action);
							}
						}}
					>
						<DialogHeader>
							<DialogTitle>
								{POWER_LABELS[action]} {name}?
							</DialogTitle>
							<DialogDescription>{WHAT[action]}</DialogDescription>
						</DialogHeader>
						<StopReason
							id={REASON_ID}
							needed={forced}
							note={route?.note}
							onChange={setReason}
							placeholder="Plugin update"
							players={players}
							value={reason}
						/>
						<DialogFooter>
							<Button onClick={onClose} type="button" variant="outline">
								Cancel
							</Button>
							<Button
								busy={power.isPending}
								disabled={short}
								type="submit"
								variant={isStoppingAction(action) ? "destructive" : "default"}
							>
								{power.isPending ? <Spinner /> : null}
								{POWER_LABELS[action]}
							</Button>
						</DialogFooter>
					</form>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
