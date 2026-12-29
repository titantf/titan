"use client";

// Change your own suggestion (#1825): its values start as they were suggested,
// on top of what the servers have now. Saving starts the vote again.
import { attributesOf, sameAttributes } from "@hype/contracts/balance/changes";
import { balanceProblems } from "@hype/contracts/balance/limits";
import { isBanList, isTextList } from "@hype/contracts/balance/lists";
import {
	BALANCE_VOTE_DAYS,
	type BalanceLive,
	type BalanceSuggestion,
	withSuggestion,
} from "@hype/contracts/balance/suggestions";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BalanceFields } from "@/components/balance/balance-fields";
import { SendError } from "@/components/core/send-error";
import {
	useCloseDialog,
	useDialogGuard,
} from "@/components/site/route-dialog/context";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { api, errorMessage } from "@/lib/api-client";
import { draftPreview, tidyDraft } from "@/lib/balance/draft";
import { draftKey, draftVersion } from "@/lib/form-draft";
import { toast } from "@/lib/toast";

import { ChangeLayout } from "./change-layout";
import { ReasonField } from "./reason-field";

const saveProblem = (error: unknown) =>
	errorMessage(error, "Could not save the edit");

export function EditSuggestionForm({
	live,
	suggestion,
}: {
	live: BalanceLive;
	suggestion: BalanceSuggestion;
}) {
	const {
		after: old,
		before,
		id,
		list,
		reason: oldReason,
		weapon,
	} = suggestion;
	const router = useRouter();
	const closeDialog = useCloseDialog();
	const now = attributesOf(list, live.changes, weapon.id) ?? before;
	const [rows, setRows] = useState(() => withSuggestion(before, old, now));
	const [reason, setReason] = useState(oldReason);
	const { data: me } = useMe();
	const [startedFrom] = useState(() => draftVersion([rows, oldReason]));
	const clearDraft = useKeptDraft(
		draftKey("balance-edit", me?.user.id, `${id}:${startedFrom}`),
		{ reason, rows },
		(kept) => {
			setReason(kept.reason);
			setRows(kept.rows);
		}
	);
	const bans = isBanList(list);
	const after = tidyDraft(list, rows);
	const isValid = bans || balanceProblems(list, after, now).length === 0;
	const save = useMutation({
		mutationFn: () =>
			api.put<BalanceSuggestion>(`/api/balance/suggestions/${id}`, {
				attributes: after,
				base: live.version,
				reason: reason.trim(),
			}),
		onError: (error) => {
			toast.error(saveProblem(error));
			router.refresh();
		},
		onSuccess: () => {
			clearDraft();
			toast.success("Saved. The vote started again.");
			if (closeDialog) {
				closeDialog({ refresh: true });
			} else {
				router.push(`/workshop/balance/${id}` as Route);
				router.refresh();
			}
		},
	});
	const isSame = sameAttributes(after, old) && reason.trim() === oldReason;
	useDialogGuard({ busy: save.isPending, dirty: !isSame });
	return (
		<ChangeLayout
			after={bans ? after : draftPreview(list, rows, now)}
			id={weapon.id}
			live={now}
			name={weapon.name}
		>
			<section className="space-y-5 rounded-xl bg-card p-4">
				{bans ? null : (
					<div className="space-y-2">
						<h2 className="font-semibold">
							{isTextList(list) ? "Write the new text" : "Change its stats"}
						</h2>
						<BalanceFields
							list={list}
							live={now}
							onChange={setRows}
							rows={rows}
						/>
					</div>
				)}
				<ReasonField onChange={setReason} value={reason} />
				<p className="rounded-lg bg-warning/15 px-3 py-2 text-sm">
					Saving clears the votes so far, tells the players who voted and starts
					the {BALANCE_VOTE_DAYS} days again.
				</p>
				<SendError error={save.error} say={saveProblem} />
				<Button
					busy={save.isPending}
					className="max-sm:w-full"
					disabled={
						!isValid ||
						isSame ||
						reason.trim() === "" ||
						sameAttributes(after, now)
					}
					onClick={() => save.mutate()}
				>
					Save the edit
				</Button>
			</section>
		</ChangeLayout>
	);
}
