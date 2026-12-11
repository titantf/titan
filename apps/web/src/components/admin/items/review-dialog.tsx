"use client";

import type { StaffItemFieldChange } from "@hype/contracts/staff-item-registry";
import {
	formatStaffItemValue,
	STAFF_ITEM_FIELD_BY_KEY,
} from "@hype/contracts/staff-item-registry";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import type { ReactNode } from "react";
import { useState } from "react";

import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { countLabel } from "@/lib/format";

export interface ReviewAnswer {
	acceptSubmission: boolean;
	confirmFree: boolean;
	confirmOwned: boolean;
	reason: string;
}

export interface ReviewCopies {
	copies: number;
	players: number;
}

function ConfirmRow({
	id,
	checked,
	onChange,
	children,
	error,
}: {
	id: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
	children: ReactNode;
	error: ReactNode;
}) {
	return (
		<div className="rounded-lg bg-warning/15 p-3">
			<div className="flex items-start gap-2.5">
				<Checkbox
					checked={checked}
					className="mt-0.5"
					id={id}
					onCheckedChange={(next) => onChange(next === true)}
				/>
				<label className="text-sm" htmlFor={id}>
					{children}
				</label>
			</div>
			{error}
		</div>
	);
}

/**
 * The review step before a risky save: every changed field before and
 * after, how many copies and players it reaches, the confirmations the
 * server will ask for, and the reason. Mount it fresh for every attempt.
 */
export function ReviewDialog({
	title,
	confirmLabel,
	changes,
	creating,
	copies,
	needsReason,
	needsFreeConfirm,
	needsOwnedConfirm,
	pendingSubmission,
	busy,
	notice,
	onClose,
	onConfirm,
}: {
	title: string;
	confirmLabel: string;
	changes: StaffItemFieldChange[];
	/** A new item: only the new values are listed. */
	creating: boolean;
	/** Copies players hold now (null while unknown or for a new item). */
	copies: ReviewCopies | null;
	needsReason: boolean;
	needsFreeConfirm: boolean;
	needsOwnedConfirm: boolean;
	/** Title of the pending workshop submission the item is made from. */
	pendingSubmission: string | null;
	busy: boolean;
	/** What the server answered to the last attempt, if it refused. */
	notice: string | null;
	onClose: () => void;
	onConfirm: (answer: ReviewAnswer) => void;
}) {
	const [reason, setReason] = useState("");
	const [free, setFree] = useState(false);
	const [owned, setOwned] = useState(false);
	const [accept, setAccept] = useState(false);
	const form = useFormErrors();
	const submit = form.onSubmit(
		() =>
			onConfirm({
				acceptSubmission: accept,
				confirmFree: free,
				confirmOwned: owned,
				reason: reason.trim(),
			}),
		() => ({
			"review-free":
				needsFreeConfirm && !free ? "Tick this to continue." : null,
			"review-owned":
				needsOwnedConfirm && !owned ? "Tick this to continue." : null,
			"review-reason":
				needsReason && reason.trim().length < MIN_REASON_LENGTH
					? "Give a reason for the audit log."
					: null,
		})
	);
	const submitLabel = accept
		? `${confirmLabel} and accept the submission`
		: confirmLabel;
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-lg">
				<form className="space-y-4" noValidate onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>
							{creating
								? "Check the new item. It is live for players as soon as you save, unless its price is 0."
								: "Check what changes. It applies to the shop and the game at once."}
						</DialogDescription>
					</DialogHeader>
					<div className="rounded-lg bg-tint p-3">
						<table className="w-full text-sm">
							<caption className="sr-only">Changed fields</caption>
							<thead>
								<tr className="text-left text-muted-foreground text-xs">
									<th className="pb-1 font-normal" scope="col">
										Field
									</th>
									{creating ? null : (
										<th className="pb-1 font-normal" scope="col">
											Before
										</th>
									)}
									<th className="pb-1 font-normal" scope="col">
										{creating ? "Value" : "After"}
									</th>
								</tr>
							</thead>
							<tbody>
								{changes.map((change) => (
									<tr className="align-top" key={change.field}>
										<th className="py-0.5 pr-3 font-medium" scope="row">
											{STAFF_ITEM_FIELD_BY_KEY[change.field].label}
										</th>
										{creating ? null : (
											<td className="break-all py-0.5 pr-3 text-muted-foreground tabular-nums">
												{formatStaffItemValue(change.field, change.before)}
											</td>
										)}
										<td className="break-all py-0.5 tabular-nums">
											{formatStaffItemValue(change.field, change.after)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					{copies ? (
						<p className="text-sm tabular-nums">
							{copies.copies === 0
								? "No player holds a copy of this item."
								: `Players hold ${countLabel(copies.copies, "copy", "copies")} of this item (${countLabel(copies.players, "player")}).`}
						</p>
					) : null}
					{needsOwnedConfirm ? (
						<ConfirmRow
							checked={owned}
							error={form.error("review-owned")}
							id="review-owned"
							onChange={(next) => {
								setOwned(next);
								form.clear("review-owned");
							}}
						>
							The change to what the item does or how it can be traded applies
							to every copy players already hold.
						</ConfirmRow>
					) : null}
					{needsFreeConfirm ? (
						<ConfirmRow
							checked={free}
							error={form.error("review-free")}
							id="review-free"
							onChange={(next) => {
								setFree(next);
								form.clear("review-free");
							}}
						>
							The item ends up at a price of 0. At price 0 it leaves the shop
							and the plain chests and cannot be sold back; a sale that takes
							the price to 0 gives it away.
						</ConfirmRow>
					) : null}
					{pendingSubmission ? (
						<div className="flex items-start gap-2.5 rounded-lg bg-tint p-3">
							<Checkbox
								checked={accept}
								className="mt-0.5"
								id="review-accept"
								onCheckedChange={(next) => setAccept(next === true)}
							/>
							<label className="text-sm" htmlFor="review-accept">
								Also accept the submission "{pendingSubmission}". Its author is
								told it was accepted. The item and the acceptance are saved
								together: both happen, or neither.
							</label>
						</div>
					) : null}
					{needsReason ? (
						<Field>
							<FieldLabel htmlFor="review-reason">
								{creating ? "What is this item for?" : "Reason"}
							</FieldLabel>
							<Textarea
								id="review-reason"
								maxLength={500}
								onChange={(e) => {
									setReason(e.target.value);
									form.clear("review-reason");
								}}
								rows={2}
								value={reason}
								{...form.invalid("review-reason")}
							/>
							{form.error("review-reason")}
						</Field>
					) : null}
					{notice ? (
						<p
							className="rounded-lg bg-destructive/14 p-3 text-destructive text-sm"
							role="alert"
						>
							{notice}
						</p>
					) : null}
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Keep editing
						</Button>
						<Button disabled={busy} type="submit">
							{submitLabel}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
