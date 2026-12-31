"use client";

import type { HireMine, HireOfferView } from "@hype/contracts/hire";
import { hireTotal } from "@hype/contracts/hire-rules";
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
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Slider } from "@hype/ui/components/slider";
import { useState } from "react";

import { GetCurrencyButton } from "@/components/commerce/swap/get-currency-button";
import { withCurrency } from "@/components/core/currency-amount";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { countLabelFull } from "@/lib/format";

import { DealSummary } from "./deal-summary";
import { startMinutes, takerSide, wholeIn } from "./hire-model";
import { useAsk } from "./use-hire";

/** The minutes as typed, kept while I get gems (#2057). */
interface HireChoices {
	text: string;
}
const hirePlace = (offer: HireOfferView) => `hire:${offer.id}`;

/** What stops me from asking at all, in full sentences. */
function stops(offer: HireOfferView, mine: HireMine, steamId: string) {
	const reasons = [...mine.reasons[takerSide(offer.kind)]];
	if (mine.job) {
		reasons.push("You already have a job. End it first.");
	}
	if (mine.asks.some((ask) => ask.askerSteamId === steamId)) {
		reasons.push(
			"You already asked someone. Wait for the answer or take it back."
		);
	}
	return reasons;
}

function AskForm({
	feePercent,
	mine,
	offer,
	onAsked,
	start,
	steamId,
}: {
	feePercent: number;
	mine: HireMine;
	offer: HireOfferView;
	onAsked: () => void;
	/** The minutes from before I went for gems. */
	start: string | null;
	steamId: string;
}) {
	const id = `hire-minutes-${offer.id}`;
	const { maxMinutes, minMinutes, player, pricePerMinute } = offer;
	const [text, setText] = useState(() => start ?? String(startMinutes(offer)));
	const form = useFormErrors();
	const ask = useAsk(onAsked);
	const typed = wholeIn(text, minMinutes, maxMinutes);
	const minutes = typed ?? minMinutes;
	const total = hireTotal(minutes, pricePerMinute);
	const iPay = takerSide(offer.kind) === "hirer";
	const short = iPay && mine.gems < total;
	const reasons = stops(offer, mine, steamId);
	const change = (next: string) => {
		setText(next);
		form.clear(id);
	};
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() =>
					ask.mutate({
						feePercent,
						minutes,
						offerId: offer.id,
						pricePerMinute,
					}),
				() => ({
					[id]:
						typed === null
							? `Pick ${minMinutes} to ${maxMinutes} minutes.`
							: null,
				})
			)}
		>
			<DialogHeader>
				<DialogTitle>
					{iPay
						? `Hire ${player.name}`
						: `Stand as a target for ${player.name}`}
				</DialogTitle>
				<DialogDescription>
					{player.name} gets 2 minutes to say yes. Gems move only after that.
				</DialogDescription>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor={id}>Minutes</FieldLabel>
				<div className="flex items-center gap-4">
					{minMinutes < maxMinutes ? (
						<Slider
							className="flex-1"
							max={maxMinutes}
							min={minMinutes}
							onValueChange={(value) =>
								change(
									String(Array.isArray(value) ? (value[0] ?? minutes) : value)
								)
							}
							step={1}
							thumbLabel="Minutes"
							value={[minutes]}
						/>
					) : null}
					<Input
						className="w-20"
						id={id}
						inputMode="numeric"
						onChange={(e) => change(e.target.value)}
						required
						value={text}
						{...form.invalid(id)}
					/>
				</div>
				{form.error(id)}
			</Field>
			<DealSummary
				feePercent={feePercent}
				minutes={minutes}
				pricePerMinute={pricePerMinute}
			/>
			{reasons.map((reason) => (
				<p className="text-destructive text-sm" key={reason}>
					{reason}
				</p>
			))}
			{short ? (
				<p className="text-destructive text-sm">
					{withCurrency(
						`This costs ${countLabelFull(total, "gem")} and you have ${countLabelFull(mine.gems, "gem")}.`
					)}
				</p>
			) : null}
			<DialogFooter className="max-sm:flex-row max-sm:*:flex-1">
				<DialogClose render={<Button type="button" variant="outline" />}>
					Cancel
				</DialogClose>
				{short && reasons.length === 0 ? (
					<GetCurrencyButton
						amount={total - mine.gems}
						currency="gems"
						keep={{
							choices: { text } satisfies HireChoices,
							place: hirePlace(offer),
						}}
					/>
				) : (
					<Button
						busy={ask.isPending}
						disabled={reasons.length > 0}
						type="submit"
					>
						Ask {player.name}
					</Button>
				)}
			</DialogFooter>
		</form>
	);
}

/** Take an offer: pick the minutes, see the whole deal, ask. */
export function HireDialog({
	feePercent,
	mine,
	offer,
	steamId,
}: {
	feePercent: number;
	mine: HireMine;
	offer: HireOfferView;
	steamId: string;
}) {
	const [open, setOpen] = useState(false);
	const [start, setStart] = useState<string | null>(null);
	useKeptChoices<HireChoices>(hirePlace(offer), true, (kept) => {
		setStart(kept.text ?? null);
		setOpen(true);
	});
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button size="sm" />}>
				{offer.kind === "target" ? "Hire" : "Stand as target"}
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<AskForm
					feePercent={feePercent}
					mine={mine}
					offer={offer}
					onAsked={() => setOpen(false)}
					start={start}
					steamId={steamId}
				/>
			</DialogContent>
		</Dialog>
	);
}
