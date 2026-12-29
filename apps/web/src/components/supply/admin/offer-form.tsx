"use client";

import type {
	SupplyAdminOffer,
	SupplyLimitPeriod,
} from "@hype/contracts/supply";
import {
	SUPPLY_MAX_DELIVERY_HOURS,
	SUPPLY_MAX_LINE_QUANTITY,
	SUPPLY_MAX_LINES,
	SUPPLY_MAX_PER_PLAYER,
	SUPPLY_MAX_STOCK,
	SUPPLY_MIN_DELIVERY_HOURS,
	SUPPLY_NON_ROOT_LINE_QUANTITY,
	SUPPLY_PITCH_MAX,
	SUPPLY_TITLE_MAX,
} from "@hype/contracts/supply-limits";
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
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { toastError } from "@/components/commerce/use-api-error";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";
import { zonePlace } from "@/lib/zone";

import { linesLabel } from "../format";
import {
	draftErrors,
	draftOf,
	type OfferDraft,
	offerBody,
	whole,
} from "./offer-draft";
import { OfferItems } from "./offer-items";

const LIMIT_PERIODS: { label: string; value: SupplyLimitPeriod }[] = [
	{ label: "Whole sale", value: "offer" },
	{ label: "Per day", value: "day" },
];

function Row({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string;
	children: (id: string) => ReactNode;
}) {
	const id = useId();
	return (
		<div className="space-y-1">
			<Label htmlFor={id}>{label}</Label>
			{children(id)}
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

/**
 * Create a supply offer, or edit the text and terms of one. The items, the
 * currency and the stock of an existing offer are fixed: staff restock it or
 * make a new offer.
 */
export function OfferForm({
	offer,
	isRoot,
	onClose,
	onSaved,
}: {
	/** The offer to edit; null creates one. */
	offer: SupplyAdminOffer | null;
	isRoot: boolean;
	onClose: () => void;
	onSaved: () => void;
}) {
	const ids = useId();
	const priceId = `${ids}-price`;
	const itemsId = `${ids}-items`;
	const endsId = `${ids}-ends`;
	const [draft, setDraft] = useState<OfferDraft>(() => draftOf(offer));
	const set = <K extends keyof OfferDraft>(key: K, value: OfferDraft[K]) =>
		setDraft((d) => ({ ...d, [key]: value }));
	const form = useFormErrors();
	const attempt = useAttemptKey();
	const editing = offer !== null;
	const limit = whole(draft.limit);

	const save = useMutation({
		mutationFn: () => {
			const payload = offerBody(draft, editing, offer ?? undefined);
			const init = { idempotencyKey: attempt.keyFor(payload) };
			return editing
				? api.patch<SupplyAdminOffer>(
						`/api/commerce/admin/supply/offers/${offer.id}`,
						payload,
						init
					)
				: api.post<SupplyAdminOffer>(
						"/api/commerce/admin/supply/offers",
						payload,
						init
					);
		},
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (saved) => {
			attempt.reset();
			toast.success(
				editing ? `${saved.title} updated` : `${saved.title} created`
			);
			onSaved();
			onClose();
		},
	});

	const submit = () => {
		const body = offerBody(draft, editing, offer ?? undefined);
		if (Object.keys(body).length === 0) {
			// Nothing was changed: there is nothing to save.
			onClose();
			return;
		}
		save.mutate();
	};

	const checks = () => {
		const errors = draftErrors(draft, editing, Date.now());
		return {
			[endsId]: errors.ends,
			[itemsId]: errors.items,
			[priceId]: errors.price,
		};
	};

	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open
		>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(submit, checks)}
				>
					<DialogHeader>
						<DialogTitle>
							{editing ? `Edit ${offer.title}` : "New supply offer"}
						</DialogTitle>
						<DialogDescription>
							{editing
								? `One order delivers ${linesLabel(offer.items)}. Orders already placed keep the price they paid.`
								: "Players see a scheduled offer on /supply a week before it opens. Every change is written to the staff log."}
						</DialogDescription>
					</DialogHeader>
					<Row label="Title">
						{(id) => (
							<Input
								id={id}
								maxLength={SUPPLY_TITLE_MAX}
								minLength={2}
								onChange={(e) => {
									set("title", e.target.value);
									form.clear(id);
								}}
								required
								value={draft.title}
								{...form.invalid(id)}
							/>
						)}
					</Row>
					<Row label="Pitch line">
						{(id) => (
							<Input
								id={id}
								maxLength={SUPPLY_PITCH_MAX}
								onChange={(e) => set("pitch", e.target.value)}
								value={draft.pitch}
							/>
						)}
					</Row>
					{editing ? null : (
						<div className="space-y-1">
							<OfferItems
								errorId={itemsId}
								lines={draft.lines}
								maxLines={SUPPLY_MAX_LINES}
								maxQuantity={
									isRoot
										? SUPPLY_MAX_LINE_QUANTITY
										: SUPPLY_NON_ROOT_LINE_QUANTITY
								}
								onChange={(lines) => {
									set("lines", lines);
									form.clear(itemsId);
								}}
							/>
							{form.error(itemsId)}
						</div>
					)}
					<div className="grid gap-4 sm:grid-cols-2">
						{editing ? null : (
							<fieldset className="space-y-1">
								<legend className="font-medium text-sm">Paid in</legend>
								<div className="flex gap-2">
									{(["credits", "gems"] as const).map((currency) => (
										<Button
											aria-pressed={draft.currency === currency}
											key={currency}
											onClick={() => set("currency", currency)}
											size="sm"
											type="button"
											variant={
												draft.currency === currency ? "default" : "outline"
											}
										>
											<CurrencyIcon className="size-4" currency={currency} />
											{currency === "credits" ? "Credits" : "Gems"}
										</Button>
									))}
								</div>
							</fieldset>
						)}
						<div className="space-y-1">
							<Label htmlFor={priceId}>
								<CurrencyIcon className="size-3.5" currency={draft.currency} />
								{draft.currency === "gems"
									? "Price in gems"
									: "Price in credits ($)"}
							</Label>
							<Input
								className="tabular-nums"
								id={priceId}
								inputMode="decimal"
								onChange={(e) => {
									set("price", e.target.value);
									form.clear(priceId);
								}}
								value={draft.price}
								{...form.invalid(priceId)}
							/>
							{form.error(priceId)}
						</div>
						{editing ? null : (
							<Row
								hint="Leave empty for unlimited. Restock adds units later."
								label="Stock"
							>
								{(id) => (
									<Input
										className="tabular-nums"
										id={id}
										max={SUPPLY_MAX_STOCK}
										min={1}
										onChange={(e) => set("stock", e.target.value)}
										type="number"
										value={draft.stock}
									/>
								)}
							</Row>
						)}
						<Row hint="Leave empty for no limit." label="Limit per player">
							{(id) => (
								<Input
									className="tabular-nums"
									id={id}
									max={SUPPLY_MAX_PER_PLAYER}
									min={1}
									onChange={(e) => set("limit", e.target.value)}
									type="number"
									value={draft.limit}
								/>
							)}
						</Row>
						{limit ? (
							<fieldset className="space-y-1">
								<legend className="font-medium text-sm">Limit period</legend>
								<div className="flex gap-2">
									{LIMIT_PERIODS.map((p) => (
										<Button
											aria-pressed={draft.limitPeriod === p.value}
											key={p.value}
											onClick={() => set("limitPeriod", p.value)}
											size="sm"
											type="button"
											variant={
												draft.limitPeriod === p.value ? "default" : "outline"
											}
										>
											{p.label}
										</Button>
									))}
								</div>
								<p className="text-muted-foreground text-xs">
									{draft.limitPeriod === "day"
										? `Each player may order ${limit} a day. It starts over at 00:00 UTC.`
										: `Each player may order ${limit} while the sale runs.`}
								</p>
							</fieldset>
						) : null}
						<Row
							hint={editing ? undefined : "Leave empty to open at once."}
							label={`Opens (${zonePlace(draft.zone)})`}
						>
							{(id) => (
								<Input
									id={id}
									onChange={(e) => set("startsAt", e.target.value)}
									type="datetime-local"
									value={draft.startsAt}
								/>
							)}
						</Row>
						<div className="space-y-1">
							<Label htmlFor={endsId}>Ends ({zonePlace(draft.zone)})</Label>
							<Input
								id={endsId}
								onChange={(e) => {
									set("endsAt", e.target.value);
									form.clear(endsId);
								}}
								type="datetime-local"
								value={draft.endsAt}
								{...form.invalid(endsId)}
							/>
							{form.error(endsId) ?? (
								<p className="text-muted-foreground text-xs">
									Leave empty for no end.
								</p>
							)}
						</div>
						<Row
							hint="At least 24 (1 day). An item the shop does not sell takes as long as its rarity does in the daily drop (rotation settings)."
							label="Delivery time in hours"
						>
							{(id) => (
								<Input
									className="tabular-nums"
									id={id}
									max={SUPPLY_MAX_DELIVERY_HOURS}
									min={SUPPLY_MIN_DELIVERY_HOURS}
									onChange={(e) => set("hours", e.target.value)}
									required
									type="number"
									value={draft.hours}
								/>
							)}
						</Row>
						<Row hint="Lower numbers come first on the page." label="Position">
							{(id) => (
								<Input
									className="tabular-nums"
									id={id}
									max={1000}
									min={-1000}
									onChange={(e) => set("sort", e.target.value)}
									type="number"
									value={draft.sort}
								/>
							)}
						</Row>
					</div>
					<Row label="Only obtainable here">
						{(id) => (
							<Switch
								checked={draft.exclusive}
								id={id}
								onCheckedChange={(checked) => set("exclusive", checked)}
							/>
						)}
					</Row>
					{form.summary()}
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Cancel
						</Button>
						<Button busy={save.isPending} type="submit">
							{editing ? "Save changes" : "Create offer"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
