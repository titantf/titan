"use client";

import type { Party } from "@hype/contracts/party";
import { Button } from "@hype/ui/components/button";
import { LogOutIcon } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";

import { PartyInviteDialog } from "./party-invite";
import { nextLeader } from "./party-model";
import { TargetPicker } from "./target-picker";
import { useLeaveParty, usePartySettings } from "./use-party";

/** The window that is open over the party. */
export type PartySheet = "invite" | "leave" | "pick" | null;

/** Leaving asks first only when it changes something for the others. */
export function useLeavePress(party: Party, open: (sheet: PartySheet) => void) {
	const leave = useLeaveParty();
	return {
		busy: leave.isPending,
		press: () => {
			if (party.leading && party.members.length > 1) {
				open("leave");
			} else {
				leave.mutate();
			}
		},
	};
}

/** Change (the leader) and Leave, on the picture and in the window's head. */
export function PartyHeadButtons({
	className,
	onSheet,
	party,
}: {
	className?: string;
	onSheet: (sheet: PartySheet) => void;
	party: Party;
}) {
	const leave = useLeavePress(party, onSheet);
	return (
		<>
			{party.leading ? (
				<Button
					className={className}
					onClick={() => onSheet("pick")}
					size="sm"
					variant="secondary"
				>
					{party.target ? "Change" : "Pick"}
				</Button>
			) : null}
			<Button
				aria-label="Leave party"
				busy={leave.busy}
				className={className}
				onClick={leave.press}
				size="icon-sm"
				title="Leave party"
				variant="secondary"
			>
				<LogOutIcon />
			</Button>
		</>
	);
}

/**
 * The windows of a party, beside the panel and the bar and not inside them:
 * what to play, invite a player, leave.
 */
export function PartySheets({
	onSheet,
	party,
	sheet,
}: {
	onSheet: (sheet: PartySheet) => void;
	party: Party;
	sheet: PartySheet;
}) {
	const settings = usePartySettings();
	const leave = useLeaveParty();
	// A window that was never opened asks for nothing and draws nothing.
	const [seen, setSeen] = useState(sheet !== null);
	if (sheet !== null && !seen) {
		setSeen(true);
	}
	if (!seen) {
		return null;
	}
	const change = (open: boolean) => {
		if (!open) {
			onSheet(null);
		}
	};
	return (
		<>
			<TargetPicker
				onOpenChange={change}
				onPick={({ key }) => {
					if (key !== party.target) {
						settings.mutate({ target: key });
					}
				}}
				open={sheet === "pick"}
				picked={party.target}
			/>
			<PartyInviteDialog
				onOpenChange={change}
				open={sheet === "invite"}
				party={party}
			/>
			<ConfirmDialog
				confirmLabel="Leave"
				description={`${nextLeader(party)} becomes the leader.`}
				onConfirm={() => leave.mutate()}
				onOpenChange={change}
				open={sheet === "leave"}
				title="Leave the party?"
			/>
		</>
	);
}
