"use client";

import type { HireMine } from "@hype/contracts/hire";
import {
	HIRE_KIND_TEXT,
	HIRE_KINDS,
	HIRE_LIMITS,
	type HireKind,
} from "@hype/contracts/hire-rules";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { useState } from "react";

import { withCurrency } from "@/components/core/currency-amount";
import { type FormErrors, useFormErrors } from "@/hooks/use-form-errors";
import { countLabel, countLabelFull } from "@/lib/format";

import { fullSplit, wholeIn } from "./hire-model";
import { useSaveOffer } from "./use-hire";

const { maxMinutes, maxPrice, minMinutes, minPrice, noteMax } = HIRE_LIMITS;
const PRICE = "hire-price";
const SHORTEST = "hire-shortest";
const LONGEST = "hire-longest";
const NOTE = "hire-note";
const MINUTES_ERROR = `Pick ${minMinutes} to ${maxMinutes} minutes.`;

function NumberField({
	form,
	id,
	label,
	onChange,
	value,
}: {
	form: FormErrors;
	id: string;
	label: string;
	onChange: (value: string) => void;
	value: string;
}) {
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				id={id}
				inputMode="numeric"
				onChange={(e) => {
					onChange(e.target.value);
					form.clear(id);
				}}
				required
				value={value}
				{...form.invalid(id)}
			/>
			{form.error(id)}
		</Field>
	);
}

/** What one full job at these numbers comes to. */
function example(
	kind: HireKind,
	feePercent: number,
	minutes: number,
	pricePerMinute: number
) {
	const { grossGems, paidGems } = fullSplit({
		feePercent,
		minutes,
		pricePerMinute,
	});
	const time = countLabel(minutes, "minute");
	return kind === "target"
		? `For ${time} you get ${countLabelFull(paidGems, "gem")} after the ${feePercent}% fee.`
		: `For ${time} you pay ${countLabelFull(grossGems, "gem")}. The target gets ${countLabelFull(paidGems, "gem")} after the ${feePercent}% fee.`;
}

function OfferForm({
	feePercent,
	mine: { offer, reasons },
	onSaved,
}: {
	feePercent: number;
	mine: HireMine;
	onSaved: () => void;
}) {
	const [kind, setKind] = useState<HireKind>(offer?.kind ?? "target");
	const [price, setPrice] = useState(offer ? String(offer.pricePerMinute) : "");
	const [shortest, setShortest] = useState(
		String(offer?.minMinutes ?? minMinutes)
	);
	const [longest, setLongest] = useState(String(offer?.maxMinutes ?? 60));
	const [note, setNote] = useState(offer?.note ?? "");
	const form = useFormErrors();
	const save = useSaveOffer(onSaved);
	const gems = wholeIn(price, minPrice, maxPrice);
	const least = wholeIn(shortest, minMinutes, maxMinutes);
	const most = wholeIn(longest, minMinutes, maxMinutes);
	const longestError = () => {
		if (most === null) {
			return MINUTES_ERROR;
		}
		return least !== null && most < least
			? "The longest time must not be shorter than the shortest time."
			: null;
	};
	const submit = () => {
		if (gems === null || least === null || most === null) {
			return;
		}
		save.mutate({
			kind,
			maxMinutes: most,
			minMinutes: least,
			note: note.trim(),
			pricePerMinute: gems,
		});
	};
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(submit, () => ({
				[LONGEST]: longestError(),
				[PRICE]: gems === null ? `Pick ${minPrice} to ${maxPrice} gems.` : null,
				[SHORTEST]: least === null ? MINUTES_ERROR : null,
			}))}
		>
			<DialogHeader>
				<DialogTitle>{offer ? "Change my offer" : "Make an offer"}</DialogTitle>
				<DialogDescription>
					Others can take it while you are on the Idle server. You still say yes
					or no to each one.
				</DialogDescription>
			</DialogHeader>
			<ToggleGroup
				aria-label="What you offer"
				className="flex-wrap"
				onValueChange={(value) => {
					const next = HIRE_KINDS.find((k) => k === (value as string[])[0]);
					if (next) {
						setKind(next);
					}
				}}
				size="sm"
				value={[kind]}
				variant="outline"
			>
				{HIRE_KINDS.map((k) => (
					<ToggleGroupItem key={k} value={k}>
						{HIRE_KIND_TEXT[k]}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<NumberField
				form={form}
				id={PRICE}
				label={`Gems per minute (${minPrice} to ${maxPrice})`}
				onChange={setPrice}
				value={price}
			/>
			<div className="grid grid-cols-2 gap-3">
				<NumberField
					form={form}
					id={SHORTEST}
					label="Shortest, minutes"
					onChange={setShortest}
					value={shortest}
				/>
				<NumberField
					form={form}
					id={LONGEST}
					label="Longest, minutes"
					onChange={setLongest}
					value={longest}
				/>
			</div>
			<Field>
				<FieldLabel htmlFor={NOTE}>Note (optional)</FieldLabel>
				<Input
					id={NOTE}
					maxLength={noteMax}
					onChange={(e) => setNote(e.target.value)}
					value={note}
				/>
				<FieldDescription>Everyone sees it on your offer.</FieldDescription>
			</Field>
			{gems !== null && most !== null ? (
				<p className="text-muted-foreground text-sm">
					{withCurrency(example(kind, feePercent, most, gems))}
				</p>
			) : null}
			{reasons[kind].map((reason) => (
				<p className="text-destructive text-sm" key={reason}>
					{reason}
				</p>
			))}
			<DialogFooter className="max-sm:flex-row max-sm:*:flex-1">
				<DialogClose render={<Button type="button" variant="outline" />}>
					Cancel
				</DialogClose>
				<Button
					busy={save.isPending}
					disabled={reasons[kind].length > 0}
					type="submit"
				>
					{offer ? "Save offer" : "Put it up"}
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Make an offer, or change the one that is up. */
export function OfferDialog({
	feePercent,
	mine,
}: {
	feePercent: number;
	mine: HireMine;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger
				render={
					<Button size="sm" variant={mine.offer ? "secondary" : "default"} />
				}
			>
				{mine.offer ? "Change" : "Make an offer"}
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<OfferForm
					feePercent={feePercent}
					mine={mine}
					onSaved={() => setOpen(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}
