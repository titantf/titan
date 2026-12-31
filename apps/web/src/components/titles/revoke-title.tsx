"use client";

import type { TitleCard, TitleRevokeResult } from "@hype/contracts/titles";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { TITLES_QUERY_KEY } from "./query";

/**
 * Staff (admin and up): take a title away from its current holder, with a
 * reason that goes into the staff log. The dialog says what happens before
 * the confirm: the chip and any XP boost end at once, the title rests until
 * it moves on, and nothing else of the player's changes.
 */
export function RevokeTitle({ card }: { card: TitleCard }) {
	const queryClient = useQueryClient();
	const rowId = card.holder?.rowId;
	const revoke = useMutation({
		mutationFn: (reason: string) =>
			api.post<TitleRevokeResult>(`/api/titles/admin/${rowId}/revoke`, {
				reason,
			}),
		onError: (error) =>
			toast.error(
				error instanceof ApiError
					? error.message
					: "Could not take the title away. Try again."
			),
		onSuccess: () => {
			toast.success(`${card.name} taken away. It rests until it moves on.`);
			queryClient.invalidateQueries({ queryKey: TITLES_QUERY_KEY });
		},
	});
	if (!rowId) {
		return null;
	}
	const who = card.holder?.player?.name ?? "A private player";
	return (
		<ReasonDialog
			confirmLabel="Take title away"
			description={`${who} loses ${card.name} now: the chip beside their name and the chat tag go${card.boostPct > 0 ? `, and so does the ${card.boostPct}% XP boost` : ""}. The title rests until it moves on; it does not pass to second place. Their items, credits and XP stay as they are. They are told, without the reason. The reason is saved in the staff log.`}
			destructive
			onConfirm={(reason) => revoke.mutateAsync(reason)}
			title={`Take ${card.name} away?`}
			trigger={
				<Button
					busy={revoke.isPending}
					className="shrink-0"
					size="sm"
					variant="secondary"
				/>
			}
		>
			Take away
		</ReasonDialog>
	);
}
