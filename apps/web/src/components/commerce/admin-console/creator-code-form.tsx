"use client";

import {
	CREATOR_CODE_MAX_LENGTH,
	CREATOR_CODE_MAX_MONTH_CENTS,
	CREATOR_CODE_MAX_PERCENT,
} from "@hype/contracts/creator-code-limits";
import type {
	AdminCreatorCode,
	CreatorCodeCreate,
	CreatorCodeEdit,
} from "@hype/contracts/creator-codes";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import {
	type PickedPlayer,
	PlayerField,
} from "@/components/admin/pickers/player-field";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { LabeledField } from "@/components/core/labeled-field";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { changedFields } from "@/lib/changed-fields";
import { formatCreditsFull } from "@/lib/format";
import { toast } from "@/lib/toast";

import { toastError } from "../use-api-error";
import {
	type CreatorNumbersInput,
	creatorCodeProblem,
	creatorNumbers,
} from "./creator-rules";

export const CREATOR_CODES_KEY = ["commerce", "admin", "creators"] as const;
export const CREATOR_CODES_PATH = "/api/commerce/admin/creator-codes";

const NO_NUMBERS: CreatorNumbersInput = { month: "", percent: "" };

/** The percent and the month limit, with the highest numbers staff can set. */
function NumberFields({
	onChange,
	value,
}: {
	onChange: (value: CreatorNumbersInput) => void;
	value: CreatorNumbersInput;
}) {
	return (
		<div className="grid gap-4 sm:grid-cols-2">
			<LabeledField
				label={`Percent of each sale (1 to ${CREATOR_CODE_MAX_PERCENT})`}
			>
				{(id) => (
					<Input
						autoComplete="off"
						className="tabular-nums"
						id={id}
						inputMode="numeric"
						maxLength={2}
						onChange={(e) => onChange({ ...value, percent: e.target.value })}
						value={value.percent}
					/>
				)}
			</LabeledField>
			<LabeledField
				label={`Most credits a month (up to ${formatCreditsFull(CREATOR_CODE_MAX_MONTH_CENTS)})`}
			>
				{(id) => (
					<Input
						autoComplete="off"
						className="tabular-nums"
						id={id}
						inputMode="decimal"
						maxLength={10}
						onChange={(e) => onChange({ ...value, month: e.target.value })}
						value={value.month}
					/>
				)}
			</LabeledField>
		</div>
	);
}

/** Root: make a code for a creator. Every field starts empty. */
export function CreatorCodeForm() {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [player, setPlayer] = useState<PickedPlayer | null>(null);
	const [code, setCode] = useState("");
	const [input, setInput] = useState(NO_NUMBERS);
	const [pending, setPending] = useState<CreatorCodeCreate | null>(null);
	const [confirming, setConfirming] = useState(false);

	const create = useMutation({
		mutationFn: (body: CreatorCodeCreate) =>
			api.post<AdminCreatorCode>(CREATOR_CODES_PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (e) => {
			attempt.settle(e);
			toastError(e);
		},
		onSuccess: async (res) => {
			attempt.reset();
			setPlayer(null);
			setCode("");
			setInput(NO_NUMBERS);
			toast.success(`Creator code ${res.code} added`);
			await queryClient.invalidateQueries({ queryKey: CREATOR_CODES_KEY });
		},
	});

	const onSubmit = (e: FormEvent) => {
		e.preventDefault();
		const problem = player ? creatorCodeProblem(code) : "Pick the creator.";
		if (problem || !player) {
			toast.error(problem ?? "Pick the creator.");
			return;
		}
		const read = creatorNumbers(input);
		if ("invalid" in read) {
			toast.error(read.invalid);
			return;
		}
		setPending({
			...read.numbers,
			code: code.trim(),
			steamId: player.steamId,
		});
		setConfirming(true);
	};

	return (
		<form className="space-y-4 rounded-lg bg-tint p-3" onSubmit={onSubmit}>
			<PlayerField label="Creator" onChange={setPlayer} value={player} />
			<LabeledField label="Code">
				{(id) => (
					<Input
						autoCapitalize="off"
						autoComplete="off"
						className="max-w-sm font-mono"
						id={id}
						maxLength={CREATOR_CODE_MAX_LENGTH}
						onChange={(e) => setCode(e.target.value)}
						spellCheck={false}
						value={code}
					/>
				)}
			</LabeledField>
			<NumberFields onChange={setInput} value={input} />
			<Button busy={create.isPending} type="submit">
				Add creator code
			</Button>
			<ConfirmDialog
				confirmLabel="Add creator code"
				description={
					pending
						? `${player?.name || player?.steamId || "The creator"} gets ${pending.percent}% of each sale that counts for ${pending.code}, at most ${formatCreditsFull(pending.monthMaxCents)} in credits a month.`
						: ""
				}
				onConfirm={() => {
					if (pending) {
						create.mutate(pending);
					}
				}}
				onOpenChange={setConfirming}
				open={confirming}
				title="Add this creator code?"
			/>
		</form>
	);
}

/** Root: change the percent and the month limit, with a reason. */
export function CreatorCodeEditDialog({
	code,
	onClose,
}: {
	code: AdminCreatorCode | null;
	onClose: () => void;
}) {
	const queryClient = useQueryClient();
	const [input, setInput] = useState(NO_NUMBERS);
	const [reason, setReason] = useState("");
	useEffect(() => {
		setInput(
			code
				? {
						month: (code.monthMaxCents / 100).toFixed(2),
						percent: String(code.percent),
					}
				: NO_NUMBERS
		);
		setReason("");
	}, [code]);

	const save = useMutation({
		mutationFn: (body: CreatorCodeEdit) =>
			api.patch<AdminCreatorCode>(`${CREATOR_CODES_PATH}/${code?.id}`, body),
		onError: (e) => toastError(e),
		onSuccess: async (res) => {
			toast.success(`${res.code} updated`);
			onClose();
			await queryClient.invalidateQueries({ queryKey: CREATOR_CODES_KEY });
		},
	});

	const onSubmit = (e: FormEvent) => {
		e.preventDefault();
		const read = creatorNumbers(input);
		if ("invalid" in read) {
			toast.error(read.invalid);
			return;
		}
		if (reason.trim().length < MIN_REASON_LENGTH) {
			toast.error("Give a reason for the staff log.");
			return;
		}
		const changes = code ? changedFields(read.numbers, code) : {};
		if (Object.keys(changes).length === 0) {
			onClose();
			return;
		}
		save.mutate({ ...changes, reason: reason.trim() });
	};

	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open={code !== null}
		>
			<DialogContent>
				<form className="space-y-4" onSubmit={onSubmit}>
					<DialogHeader>
						<DialogTitle>Edit {code?.code}</DialogTitle>
						<DialogDescription>
							The new percent counts for sales from now on. The month limit
							counts from the next payout.
						</DialogDescription>
					</DialogHeader>
					<NumberFields onChange={setInput} value={input} />
					<LabeledField label="Reason">
						{(id) => (
							<Textarea
								id={id}
								maxLength={500}
								onChange={(e) => setReason(e.target.value)}
								rows={2}
								value={reason}
							/>
						)}
					</LabeledField>
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Cancel
						</Button>
						<Button busy={save.isPending} type="submit">
							Save changes
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
