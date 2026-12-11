"use client";

import type { SupplyAdminOffer } from "@hype/contracts/supply";
import {
	SUPPLY_MAX_DELIVERY_HOURS,
	SUPPLY_MAX_LINE_QUANTITY,
	SUPPLY_MAX_LINES,
	SUPPLY_MAX_PER_PLAYER,
	SUPPLY_MAX_STOCK,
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
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { toastError } from "@/components/commerce/use-api-error";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { linesLabel } from "../format";
import { ItemPicker } from "./item-picker";
import type { OfferDraft } from "./offer-draft";
import { draftErrors, draftOf, offerBody } from "./offer-draft";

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

	const save = useMutation({
		mutationFn: () => {
			const payload = offerBody(draft, editing);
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
					onSubmit={form.onSubmit(() => save.mutate(), checks)}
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
							<ItemPicker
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
											{currency === "credits" ? "Credits" : "Gems"}
										</Button>
									))}
								</div>
							</fieldset>
						)}
						<div className="space-y-1">
							<Label htmlFor={priceId}>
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
						<Row
							hint={editing ? undefined : "Leave empty to open at once."}
							label="Opens (UTC)"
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
							<Label htmlFor={endsId}>Ends (UTC)</Label>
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
							hint="0 delivers at once. An instant order cannot be cancelled."
							label="Delivery time in hours"
						>
							{(id) => (
								<Input
									className="tabular-nums"
									id={id}
									max={SUPPLY_MAX_DELIVERY_HOURS}
									min={0}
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
						<Button disabled={save.isPending} type="submit">
							{editing ? "Save changes" : "Create offer"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
