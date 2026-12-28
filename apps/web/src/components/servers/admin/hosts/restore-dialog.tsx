"use client";

import {
	type HostBackup,
	mayHavePlayers,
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
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { hostStatusQuery } from "./host-queries";
import { reasonTooShort, StopReason } from "./stop-reason";

/** The answer to the question below, as the API takes it. */
export interface RestoreInput {
	force: boolean;
	reason: string;
}

interface RestoreFormProps {
	backup: HostBackup;
	busy: boolean;
	id: string;
	onClose: () => void;
	onRestore: (input: RestoreInput) => void;
}

function RestoreForm({
	backup,
	busy,
	id,
	onClose,
	onRestore,
}: RestoreFormProps) {
	const [reason, setReason] = useState("");
	const status = useQuery(hostStatusQuery(id));
	// Until the status is there, or when the last read failed, nobody knows who plays.
	const known = status.error ? undefined : status.data;
	const players = known?.playersOnline ?? null;
	const force = mayHavePlayers(players, known?.state ?? null);
	const short = force && reasonTooShort(reason);
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				if (!short) {
					onRestore({ force, reason: reason.trim() });
				}
			}}
		>
			<DialogHeader>
				<DialogTitle>Restore {backup.name}?</DialogTitle>
				<DialogDescription>
					The server's files go back to this backup. Changes made since then are
					lost. The server stops while it restores.
				</DialogDescription>
			</DialogHeader>
			<StopReason
				id="restore-reason"
				needed={force}
				onChange={setReason}
				placeholder="Broken plugin update"
				players={players}
				value={reason}
			/>
			<DialogFooter>
				<Button onClick={onClose} type="button" variant="outline">
					Cancel
				</Button>
				<Button
					busy={busy}
					disabled={short}
					type="submit"
					variant="destructive"
				>
					{busy ? <Spinner /> : null}
					Restore
				</Button>
			</DialogFooter>
		</form>
	);
}

/**
 * Asks before a backup is put back. The game stops for it, so it follows the
 * rule of the power actions: a reason when somebody plays or may play.
 */
export function RestoreDialog({
	backup,
	...form
}: Omit<RestoreFormProps, "backup"> & { backup: HostBackup | null }) {
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					form.onClose();
				}
			}}
			open={backup !== null}
		>
			<DialogContent className="sm:max-w-md">
				{backup ? (
					<RestoreForm backup={backup} key={backup.id} {...form} />
				) : null}
			</DialogContent>
		</Dialog>
	);
}
