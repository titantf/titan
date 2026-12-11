"use client";

import { Input } from "@hype/ui/components/input";

import { isOfferIdValid } from "./admin-rules";
import { NoteDialog } from "./note-dialog";
import type { useOrderActions } from "./use-admin-actions";

type OrderActions = ReturnType<typeof useOrderActions>;

/** Grants the order's Titan+ by hand after staff checked the Steam trade. */
export function FulfilOrderDialog({ actions }: { actions: OrderActions }) {
	const { fulfil, fulfilFor, note, offerId, setFulfilFor, setNote } = actions;
	return (
		<NoteDialog
			confirmLabel="Fulfil and grant"
			description={
				<>
					Grants {fulfilFor?.months} month(s) of Titan+ to{" "}
					{fulfilFor?.user.name || fulfilFor?.steamId}. Only do this after
					verifying in the bot's Steam trade history that the trade of{" "}
					{fulfilFor?.keysRequired} key(s) is complete (never during a trade
					hold).
				</>
			}
			disabled={fulfil.isPending || !isOfferIdValid(offerId)}
			intro={
				fulfilFor?.tradeOfferId ? (
					<p className="text-muted-foreground text-sm">
						Recorded against the bot's offer{" "}
						<span className="font-mono">{fulfilFor.tradeOfferId}</span>.
					</p>
				) : (
					<Input
						aria-label="Steam trade offer id (optional)"
						inputMode="numeric"
						onChange={(e) => actions.setOfferId(e.target.value.trim())}
						placeholder="Steam trade offer id (optional)"
						value={offerId}
					/>
				)
			}
			note={note}
			noteLabel="Reason / evidence"
			notePlaceholder="Reason / evidence (trade id, screenshot link)"
			onClose={() => setFulfilFor(null)}
			onConfirm={() =>
				fulfilFor &&
				fulfil.mutate({
					id: fulfilFor.id,
					note,
					tradeOfferId: fulfilFor.tradeOfferId ? "" : offerId,
				})
			}
			onNoteChange={setNote}
			open={Boolean(fulfilFor)}
			title={<>Manually fulfil {fulfilFor?.code}</>}
		/>
	);
}

/** Marks an order failed when the keys never arrived (no Titan+). */
export function CloseOrderDialog({ actions }: { actions: OrderActions }) {
	const { fail, failFor, note, setFailFor, setNote } = actions;
	return (
		<NoteDialog
			confirmLabel="Close order"
			description="Marks the order failed and frees the player's order slot. No Titan+ is granted; a still-open offer is declined by the bot. Use it when the keys never arrived."
			destructive
			disabled={fail.isPending}
			note={note}
			noteLabel="Reason (shown to the player)"
			onClose={() => setFailFor(null)}
			onConfirm={() => failFor && fail.mutate({ id: failFor.id, note })}
			onNoteChange={setNote}
			open={Boolean(failFor)}
			title={<>Close order {failFor?.code}</>}
		/>
	);
}
