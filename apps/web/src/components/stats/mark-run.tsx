"use client";

// Staff take a run off the MvM records, or put it back (#1831). A file of its
// own: players never load it. The words are what the button does, never the
// state of the run, which RunInvalid shows (#2408).
import { Button } from "@hype/ui/components/button";
import { BanIcon, RotateCcwIcon } from "lucide-react";

import { ReasonDialog } from "@/components/core/reason-dialog";
import { useMarketAction } from "@/components/market/use-market-action";
import { api } from "@/lib/api-client";

/** `valid` is what the run becomes: true puts it back on the records. */
export function MarkRun({ id, valid }: { id: string; valid: boolean }) {
	const label = valid ? "Count run again" : "Invalidate run";
	const mark = useMarketAction(
		(reason: string, attempt) =>
			api.post(
				`/api/admin/mission-runs/${id}/valid`,
				{ reason, valid },
				attempt
			),
		{
			success: () =>
				valid
					? "The run counts again. The records show it within a minute."
					: "The run is invalid. The records show it within a minute.",
		}
	);
	return (
		<ReasonDialog
			confirmLabel={label}
			description={
				valid
					? "It counts for the records, best times and star times again."
					: "It stays saved, but no longer counts for the records, best times and star times. XP the players got for it stays theirs."
			}
			destructive={!valid}
			onConfirm={(reason) => mark.mutateAsync(reason)}
			title={valid ? "Count this run again?" : "Invalidate this run?"}
			trigger={
				// The line round it: some rows have a tint of their own.
				<Button
					busy={mark.isPending}
					className="border-border text-foreground pointer-coarse:h-11"
					size="sm"
					variant="outline"
				/>
			}
		>
			{valid ? (
				<RotateCcwIcon data-icon="inline-start" />
			) : (
				<BanIcon data-icon="inline-start" />
			)}
			{/* A phone has room for one word beside the waves (#5384). */}
			{valid ? (
				label
			) : (
				<span>
					Invalidate<span className="max-sm:sr-only"> run</span>
				</span>
			)}
		</ReasonDialog>
	);
}
