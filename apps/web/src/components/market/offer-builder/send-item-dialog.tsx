"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { FieldError } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { ApiError, api } from "@/lib/api-client";

import type { PartnerCheck } from "../types";
import { errorMessage } from "../use-market-action";
import { OfferBuilder } from "./offer-builder";
import { parseTradeUrl, partnerProblem, type TradeUrlParts } from "./trade-url";

/** Why the player could not be looked up, or cannot get an offer. */
function problemOf(error: unknown, check: PartnerCheck | undefined) {
	if (error) {
		return error instanceof ApiError && error.status === 404
			? "This user does not exist."
			: errorMessage(error);
	}
	return check ? partnerProblem(check) : null;
}

function SendItemSteps({
	inventoryItemId,
	onSent,
}: {
	inventoryItemId: string;
	onSent: () => void;
}) {
	const urlId = useId();
	const [text, setText] = useState("");
	const form = useFormErrors();
	const lookup = useMutation({
		mutationFn: ({ partner, secret }: TradeUrlParts) =>
			api.get<PartnerCheck>("/api/market/trades/partner", { partner, secret }),
	});
	const check = lookup.data;
	const url = lookup.variables;
	if (check?.status === "ok" && url) {
		return (
			<>
				<DialogHeader>
					<DialogTitle>Trading with {check.partner.name}</DialogTitle>
					<DialogDescription>
						Your item is on your side. Nothing is held until your partner
						accepts.
					</DialogDescription>
				</DialogHeader>
				<OfferBuilder
					mine={[inventoryItemId]}
					onSent={onSent}
					partner={check.partner}
					partnerRef={url.partner}
					secret={url.secret}
				/>
			</>
		);
	}
	const problem = problemOf(lookup.error, check);
	return (
		<>
			<DialogHeader>
				<DialogTitle>Send in a trade</DialogTitle>
				<DialogDescription>Who is it for?</DialogDescription>
			</DialogHeader>
			<form
				className="space-y-4"
				noValidate
				onSubmit={form.onSubmit(
					() => {
						const parts = parseTradeUrl(text);
						if (parts) {
							lookup.mutate(parts);
						}
					},
					() => ({
						[urlId]: parseTradeUrl(text)
							? null
							: "Paste the player's Titan trade URL.",
					})
				)}
			>
				<div className="space-y-1.5">
					<Label htmlFor={urlId}>Their trade URL</Label>
					<Input
						autoComplete="off"
						id={urlId}
						inputMode="url"
						onChange={(event) => {
							setText(event.target.value);
							form.clear(urlId);
							lookup.reset();
						}}
						placeholder="https://titan.tf/trading/new?partner=…"
						value={text}
						{...form.invalid(urlId)}
					/>
					{form.error(urlId)}
					{problem ? <FieldError>{problem}</FieldError> : null}
					<p className="text-muted-foreground text-xs">
						Ask the player for it: they copy it from the Trading page.
					</p>
				</div>
				<Button disabled={lookup.isPending} type="submit">
					Continue
				</Button>
			</form>
		</>
	);
}

/**
 * Send one of your items in a trade offer from where you see it (#1525): the
 * player's trade URL, then the offer builder with the item on your side.
 */
export function SendItemDialog({
	inventoryItemId,
	onOpenChange,
	onSent,
	open,
}: {
	inventoryItemId: string;
	onOpenChange: (open: boolean) => void;
	onSent: () => void;
	open: boolean;
}) {
	return (
		<Dialog disablePointerDismissal onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-5xl">
				<SendItemSteps inventoryItemId={inventoryItemId} onSent={onSent} />
			</DialogContent>
		</Dialog>
	);
}
