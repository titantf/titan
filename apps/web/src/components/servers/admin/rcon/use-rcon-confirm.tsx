"use client";

import { rconWarning, redactRcon } from "@hype/contracts/staff-rcon";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import { type ReactNode, useState } from "react";

/**
 * Runs a console line, and asks first when it hits everyone on the server: a
 * map change, a stopped server, a whole team kicked (titantf/titan#1477).
 * `server` names the server in the question, where the page lets you pick one.
 */
export function useRconConfirm(
	run: (line: string) => void,
	server?: string
): {
	ask: (line: string) => void;
	dialog: ReactNode;
} {
	const [line, setLine] = useState("");
	const [open, setOpen] = useState(false);
	const ask = (next: string) => {
		if (rconWarning(next)) {
			setLine(next);
			setOpen(true);
			return;
		}
		run(next);
	};
	return {
		ask,
		dialog: (
			<AlertDialog onOpenChange={setOpen} open={open}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Run this command?</AlertDialogTitle>
						<AlertDialogDescription>{rconWarning(line)}</AlertDialogDescription>
					</AlertDialogHeader>
					{server ? (
						<p className="wrap-anywhere text-sm">
							Server: <span className="font-medium">{server}</span>
						</p>
					) : null}
					<code className="max-h-32 overflow-y-auto break-all rounded-lg bg-muted px-3 py-2 font-mono text-sm">
						{redactRcon(line)}
					</code>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								setOpen(false);
								run(line);
							}}
							variant="destructive"
						>
							Run it
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		),
	};
}
