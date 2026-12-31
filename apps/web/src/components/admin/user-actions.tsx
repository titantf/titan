"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { api, attemptFinished } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import {
	balanceErrorText,
	balanceRequest,
	isOtherChange,
	newBalanceKey,
} from "./balance-request";
import { SimpleSelect } from "./simple-select";

// The role dialog lives in ./staff-role-dialog.tsx, the ban dialog in
// ./ban-dialog.tsx.

interface DialogProps {
	onDone: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	userId: string;
}

const CURRENCIES = [
	{ label: "Credits ($)", value: "credits" },
	{ label: "Gems", value: "gems" },
	{ label: "Lucky coins", value: "luckycoins" },
	{ label: "Reward tickets", value: "tickets" },
] as const;
type CurrencyKey = (typeof CURRENCIES)[number]["value"];
/** Admins grant and remove reward tickets; the money is for a root admin. */
const ADMIN_CURRENCIES = CURRENCIES.filter(({ value }) => value === "tickets");

const DIRECTIONS = [
	{ label: "Add", value: "add" },
	{ label: "Remove", value: "remove" },
] as const;

/** Credit or debit a balance through the wallet (root; tickets: admin). */
export function BalanceDialog({
	open,
	onOpenChange,
	userId,
	userName,
	isRoot,
	onDone,
}: DialogProps & { isRoot: boolean; userName: string }) {
	const [currency, setCurrency] = useState<CurrencyKey>(
		isRoot ? "gems" : "tickets"
	);
	const [direction, setDirection] = useState<"add" | "remove">("add");
	const [amount, setAmount] = useState("");
	const [note, setNote] = useState("");
	// One Idempotency-Key per opened form: a double click, or a retry after
	// a lost response (503 OUTCOME_UNKNOWN, network error), replays the first
	// attempt instead of applying the adjustment twice. A refusal ends the
	// attempt: the next click is a new one.
	const [key, setKey] = useState(newBalanceKey);

	const parsed = Number(amount);
	const units =
		currency === "credits" ? Math.round(parsed * 100) : Math.trunc(parsed);
	const valid = Number.isFinite(parsed) && units > 0 && note.trim().length >= 3;
	const verb = direction === "add" ? "Add" : "Remove";
	// The confirm button names amount, currency and recipient.
	const submitLabel = valid ? (
		<span>
			{verb} <CurrencyAmount amount={units} currency={currency} />{" "}
			{direction === "add" ? "to" : "from"} {userName}
		</span>
	) : (
		verb
	);

	const mutation = useMutation({
		mutationFn: () =>
			api.post(
				...balanceRequest(
					userId,
					{
						amount: direction === "add" ? units : -units,
						currency,
						note: note.trim(),
					},
					key
				)
			),
		onError: (e) => {
			toast.error(balanceErrorText(e));
			if (attemptFinished(e)) {
				setKey(newBalanceKey());
			}
			if (isOtherChange(e)) {
				// The page behind the form shows the balance to check.
				onDone();
			}
		},
		onSuccess: () => {
			toast.success("Balance updated");
			setAmount("");
			setNote("");
			setKey(newBalanceKey());
			onOpenChange(false);
			onDone();
		},
	});

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Adjust balance</DialogTitle>
					<DialogDescription>
						Adjusting <strong>{userName}</strong>. Recorded in the ledger
						(reason “admin”), the audit log, and the player is notified.
					</DialogDescription>
				</DialogHeader>
				<div className="grid grid-cols-2 gap-3">
					<Field>
						<FieldLabel htmlFor="bal-dir">Action</FieldLabel>
						<SimpleSelect
							id="bal-dir"
							onChange={setDirection}
							options={DIRECTIONS}
							value={direction}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="bal-cur">Currency</FieldLabel>
						<SimpleSelect
							id="bal-cur"
							onChange={setCurrency}
							options={isRoot ? CURRENCIES : ADMIN_CURRENCIES}
							value={currency}
						/>
					</Field>
					<Field className="col-span-2">
						<FieldLabel htmlFor="bal-amount">Amount</FieldLabel>
						<Input
							id="bal-amount"
							inputMode="decimal"
							min={0}
							onChange={(e) => setAmount(e.target.value)}
							placeholder={currency === "credits" ? "12.50" : "100"}
							type="number"
							value={amount}
						/>
						{currency === "credits" ? (
							<FieldDescription>Dollars; stored in cents.</FieldDescription>
						) : null}
						{currency === "luckycoins" && direction === "add" ? (
							<FieldDescription>
								Only to correct a mistake. Lucky Coins come from playing: never
								sell them or give them as a prize.
							</FieldDescription>
						) : null}
					</Field>
					<Field className="col-span-2">
						<FieldLabel htmlFor="bal-note">Reason (required)</FieldLabel>
						<Input
							id="bal-note"
							maxLength={200}
							onChange={(e) => setNote(e.target.value)}
							placeholder="Gem order #123, refund, …"
							value={note}
						/>
					</Field>
				</div>
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Cancel
					</Button>
					<Button
						busy={mutation.isPending}
						disabled={!valid}
						onClick={() => mutation.mutate()}
						variant={direction === "remove" ? "destructive" : "default"}
					>
						{submitLabel}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
