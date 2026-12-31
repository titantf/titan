"use client";

import {
	type EndSubscriptionResult,
	SUBSCRIBER_ENDED_DAYS,
	SUBSCRIBER_ENDING_DAYS,
	type SubscriberCounts,
	type SubscriberRow,
} from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { StatTile } from "@/components/admin/kit/surface";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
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

/** What ending needs to know of a player: a list row, or their staff page. */
type EndTarget = Pick<SubscriberRow, "id" | "lifetime" | "name">;

const endToast = (row: EndTarget) => `end-plus-${row.id}`;

/** Confirm with a reason, then end the player's Titan Plus (admins). */
export function EndDialog({
	row,
	open,
	onClose,
	onDone,
}: {
	/** The last chosen row; kept while the dialog closes so its text stays put. */
	row: EndTarget | null;
	open: boolean;
	onClose: () => void;
	onDone: () => void;
}) {
	const end = useMutation({
		mutationFn: (input: { reason: string; target: EndTarget }) =>
			api.post<EndSubscriptionResult>(
				`/api/commerce/admin/subscribers/${input.target.id}/end`,
				{ lifetime: input.target.lifetime || undefined, reason: input.reason }
			),
		onError: (e, input) =>
			toast.error(errorMessage(e), { id: endToast(input.target) }),
		// The dialog may be closed before the answer: say that it runs (#1533).
		onMutate: ({ target }) => {
			toast.loading(`Ending the Titan+ of ${target.name}`, {
				id: endToast(target),
			});
		},
		onSuccess: (_, input) => {
			toast.success(`Titan+ of ${input.target.name} ended`, {
				id: endToast(input.target),
			});
			onDone();
		},
	});
	return (
		<ReasonDialog
			confirmLabel={row?.lifetime ? "End lifetime Titan+" : "End Titan+"}
			description={
				row?.lifetime
					? "This player has Titan+ for life. It ends now and can only come back with a new grant. Nothing is refunded and the player is not told."
					: "Titan+ ends now. The time left is gone, nothing is refunded and the player is not told."
			}
			destructive
			onConfirm={(reason) =>
				row ? end.mutateAsync({ reason, target: row }) : undefined
			}
			onOpenChange={(next) => {
				if (!next) {
					onClose();
				}
			}}
			open={open && row !== null}
			title={
				row?.lifetime
					? `End the lifetime Titan+ of ${row.name}?`
					: `End the Titan+ of ${row?.name ?? "this player"}?`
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
				value={<Num value={counts.active} />}
			/>
			<StatTile
				hint={
					counts.ending > 0 ? "Their Titan+ ends this week" : "Nobody this week"
				}
				label={`Ending within ${SUBSCRIBER_ENDING_DAYS} days`}
				tone={counts.ending > 0 ? "attention" : "plain"}
				value={<Num value={counts.ending} />}
			/>
			<StatTile
				hint="Never ends"
				label="Lifetime"
				value={<Num value={counts.lifetime} />}
			/>
			<StatTile
				hint="Not renewed since"
				label={`Ended in the last ${SUBSCRIBER_ENDED_DAYS} days`}
				value={<Num value={counts.ended} />}
			/>
		</div>
	);
}
