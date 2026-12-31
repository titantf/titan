"use client";

import type { ServerLogRow } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { toastError } from "@/components/commerce/use-api-error";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { When } from "./shared";

/** Undo of one log entry (#498): the button, or who already undid it. */
export function LogUndo({ row }: { row: ServerLogRow }) {
	if (row.undo?.state === "undone") {
		return (
			<div className="text-muted-foreground text-xs">
				<div>Undone by {row.undo.by}</div>
				<When date={row.undo.at} />
			</div>
		);
	}
	return row.undo ? <UndoButton row={row} /> : null;
}

function UndoButton({ row }: { row: ServerLogRow }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: ["admin", "logs"] });
	const undo = useMutation({
		mutationFn: (body: { reason: string }) =>
			api.post(`/api/admin/logs/${row.id}/undo`, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
			// Refused: someone else may have undone or changed it meanwhile.
			refresh();
		},
		onSuccess: () => {
			attempt.reset();
			refresh();
			toast.success("Action undone.");
		},
	});
	return (
		<ReasonDialog
			confirmLabel="Undo action"
			description={
				<span className="line-clamp-6 break-words">{row.message}</span>
			}
			onConfirm={(reason) => undo.mutateAsync({ reason })}
			title="Undo this action?"
			trigger={<Button busy={undo.isPending} size="sm" variant="secondary" />}
		>
			Undo
		</ReasonDialog>
	);
}
