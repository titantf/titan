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
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api, errorMessage } from "@/lib/api-client";
import { formatCredits, formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { balanceRequest } from "./balance-request";
import { SimpleSelect } from "./simple-select";

// The role dialog lives in ./staff-role-dialog.tsx.

interface DialogProps {
	onDone: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	userId: string;
}

const BAN_DURATIONS = [
	{ label: "Permanent", value: "0" },
	{ label: "1 day", value: "1" },
	{ label: "3 days", value: "3" },
	{ label: "7 days", value: "7" },
	{ label: "30 days", value: "30" },
	{ label: "90 days", value: "90" },
	{ label: "1 year", value: "365" },
] as const;

export function BanDialog({ open, onOpenChange, userId, onDone }: DialogProps) {
	const [reason, setReason] = useState("");
	const [days, setDays] =
		useState<(typeof BAN_DURATIONS)[number]["value"]>("0");
	const form = useFormErrors();
	const mutation = useMutation({
		mutationFn: () =>
			api.post(`/api/admin/users/${userId}/ban`, {
				expiresInDays: Number(days) || undefined,
				reason: reason.trim(),
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => {
			toast.success("Player banned and signed out");
			setReason("");
			onOpenChange(false);
			onDone();
		},
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				{/* useFormErrors: Ban stays enabled; an empty reason is explained
				    inline and focused instead of a silently disabled button. */}
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(
						() => mutation.mutate(),
						() => ({ "ban-reason": reason.trim() ? null : "Give a reason." })
					)}
				>
					<DialogHeader>
						<DialogTitle>Ban user</DialogTitle>
						<DialogDescription>
							A banned player is signed out everywhere and cannot sign in. The
							ban and its reason stay in the ban history.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4">
						<Field>
							<FieldLabel htmlFor="ban-reason">Reason</FieldLabel>
							<Textarea
								id="ban-reason"
								maxLength={500}
								onChange={(e) => {
									setReason(e.target.value);
									form.clear("ban-reason");
								}}
								rows={3}
								value={reason}
								{...form.invalid("ban-reason")}
							/>
							{form.error("ban-reason")}
						</Field>
						<Field>
							<FieldLabel htmlFor="ban-duration">Duration</FieldLabel>
							<SimpleSelect
								id="ban-duration"
								onChange={setDays}
								options={BAN_DURATIONS}
								value={days}
							/>
						</Field>
					</div>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
							disabled={mutation.isPending}
							type="submit"
							variant="destructive"
						>
							Ban
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

const CURRENCIES = [
	{ label: "Credits ($)", value: "credits" },
	{ label: "Gems", value: "gems" },
	{ label: "Lucky coins", value: "luckycoins" },
	{ label: "Tokens", value: "tokens" },
] as const;
type CurrencyKey = (typeof CURRENCIES)[number]["value"];

const DIRECTIONS = [
	{ label: "Add", value: "add" },
	{ label: "Remove", value: "remove" },
] as const;

const newKey = () => crypto.randomUUID().replaceAll("-", "");

/** Credit or debit a balance through the wallet (root only). */
export function BalanceDialog({
	open,
	onOpenChange,
	userId,
	userName,
	onDone,
}: DialogProps & { userName: string }) {
	const [currency, setCurrency] = useState<CurrencyKey>("gems");
	const [direction, setDirection] = useState<"add" | "remove">("add");
	const [amount, setAmount] = useState("");
	const [note, setNote] = useState("");
	// One Idempotency-Key per opened form: a double click, or a retry after
	// a lost response (503 OUTCOME_UNKNOWN, network error), replays the first
	// attempt instead of applying the adjustment twice.
	const [key, setKey] = useState(newKey);

	const parsed = Number(amount);
	const units =
		currency === "credits" ? Math.round(parsed * 100) : Math.trunc(parsed);
	const valid = Number.isFinite(parsed) && units > 0 && note.trim().length >= 3;
	const currencyLabel =
		CURRENCIES.find((c) => c.value === currency)?.label ?? currency;
	const amountLabel =
		currency === "credits" ? formatCredits(units) : formatNumber(units);
	const verb = direction === "add" ? "Add" : "Remove";
	// The confirm button names amount, currency and recipient.
	const submitLabel = valid
		? `${verb} ${amountLabel} ${currencyLabel} ${direction === "add" ? "to" : "from"} ${userName}`
		: verb;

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
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => {
			toast.success("Balance updated");
			setAmount("");
			setNote("");
			setKey(newKey());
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
							options={CURRENCIES}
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
						disabled={!valid || mutation.isPending}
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
