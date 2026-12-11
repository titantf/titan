"use client";

import type {
	EndSubscriptionResult,
	SubscriberCounts,
	SubscriberRow,
} from "@hype/contracts/staff-people";
import {
	SUBSCRIBER_ENDED_DAYS,
	SUBSCRIBER_ENDING_DAYS,
} from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { StatTile } from "@/components/admin/kit/surface";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel, formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

/** Copies the SteamID64s of the rows on screen, one per line. */
export function CopySteamIds({ items }: { items: SubscriberRow[] }) {
	const { copied, copy } = useCopied();
	return (
		<Button
			disabled={items.length === 0}
			onClick={async () => {
				if (await copy(items.map((i) => i.steamId).join("\n"))) {
					toast.success(`Copied ${countLabel(items.length, "SteamID")}`);
				} else {
					toast.error("Could not copy");
				}
			}}
			variant="outline"
		>
			<CopyCheckIcon copied={copied} />
			Copy SteamIDs
		</Button>
	);
}

/** Confirm with a reason, then end the player's Titan Plus (owners only). */
export function EndDialog({
	row,
	open,
	onClose,
	onDone,
}: {
	/** The last chosen row; kept while the dialog closes so its text stays put. */
	row: SubscriberRow | null;
	open: boolean;
	onClose: () => void;
	onDone: () => void;
}) {
	const end = useMutation({
		mutationFn: (input: { reason: string; target: SubscriberRow }) =>
			api.post<EndSubscriptionResult>(
				`/api/commerce/admin/subscribers/${input.target.id}/end`,
				{ lifetime: input.target.lifetime || undefined, reason: input.reason }
			),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (_, input) => {
			toast.success(`Titan Plus of ${input.target.name} ended`);
			onDone();
		},
	});
	return (
		<ReasonDialog
			confirmLabel={
				row?.lifetime ? "End lifetime Titan Plus" : "End Titan Plus"
			}
			description={
				row?.lifetime
					? "This player has Titan Plus for life. It ends now and can only come back with a new grant. Nothing is refunded and the player is not told."
					: "Titan Plus ends now. The time left is gone, nothing is refunded and the player is not told."
			}
			destructive
			onConfirm={(reason) => {
				if (row) {
					end.mutate({ reason, target: row });
				}
			}}
			onOpenChange={(next) => {
				if (!next) {
					onClose();
				}
			}}
			open={open && row !== null}
			title={
				row?.lifetime
					? `End the lifetime Titan Plus of ${row.name}?`
					: `End the Titan Plus of ${row?.name ?? "this player"}?`
			}
		/>
	);
}

/** The four counters above the list (all subscribers, not the current search). */
export function SubscriberTiles({ counts }: { counts: SubscriberCounts }) {
	return (
		<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
			<StatTile
				hint="Lifetime included"
				label="Active now"
				value={formatNumber(counts.active)}
			/>
			<StatTile
				hint={
					counts.ending > 0
						? "Their Titan Plus ends this week"
						: "Nobody this week"
				}
				label={`Ending within ${SUBSCRIBER_ENDING_DAYS} days`}
				tone={counts.ending > 0 ? "attention" : "plain"}
				value={formatNumber(counts.ending)}
			/>
			<StatTile
				hint="Never ends"
				label="Lifetime"
				value={formatNumber(counts.lifetime)}
			/>
			<StatTile
				hint="Not renewed since"
				label={`Ended in the last ${SUBSCRIBER_ENDED_DAYS} days`}
				value={formatNumber(counts.ended)}
			/>
		</div>
	);
}
