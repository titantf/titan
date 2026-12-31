"use client";

import type { AccountMoveResult } from "@hype/contracts/account-moves";
import type { AdminUserDetail } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { toastError } from "@/components/commerce/use-api-error";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

const STATUS_TEXT = {
	done: "Finished.",
	failed: "Part of the history still names the old SteamID64.",
	switched: "The history is still being updated in the background.",
} as const;

/** The move this account was part of (#246), on both accounts' staff pages. */
export function AccountMoveNotice({
	data,
	isRoot,
	onDone,
}: {
	data: AdminUserDetail;
	isRoot: boolean;
	onDone: () => void;
}) {
	const move = data.accountMove;
	const { id } = data.user;
	const resume = useMutation({
		mutationFn: () =>
			api.post<AccountMoveResult>(`/api/admin/users/${id}/move/resume`, {}),
		onError: (error) => toastError(error),
		onSuccess: () => {
			toast.success("The move goes on in the background");
			onDone();
		},
	});
	if (!move) {
		return null;
	}
	const rest = Object.entries(move.clashes);
	const other = move.locked ? move.userId : move.shellUserId;
	return (
		<div className="space-y-2 rounded-xl bg-muted p-4 text-sm" role="status">
			<p className="font-semibold">
				{move.locked
					? "Locked: the player was moved to another Steam account"
					: `Moved here from Steam account ${move.fromSteamId}`}
			</p>
			<p className="break-words text-muted-foreground">
				<StaffTime date={move.createdAt} line relative={false} />. Reason:{" "}
				{move.reason} {STATUS_TEXT[move.status]}
			</p>
			{rest.length > 0 ? (
				<p className="break-words">
					Rows that kept the old SteamID64:{" "}
					{rest.map(([key, count]) => `${key} (${count})`).join(", ")}
				</p>
			) : null}
			{move.lastError ? <p className="break-words">{move.lastError}</p> : null}
			<div className="flex flex-wrap items-center gap-3">
				<Link className="underline" href={`/admin/users/${other}` as Route}>
					{move.locked ? "The player's account" : "The locked account"}
				</Link>
				{isRoot && move.status === "failed" ? (
					<Button
						busy={resume.isPending}
						onClick={() => resume.mutate()}
						size="sm"
						variant="outline"
					>
						Try again
					</Button>
				) : null}
			</div>
		</div>
	);
}
