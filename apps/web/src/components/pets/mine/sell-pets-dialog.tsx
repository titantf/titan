"use client";

// Several pets on the Market at once (#4585): a price for each, all checked
// against the cap the server uses, then one saved job lists them.
import type { OwnPet } from "@hype/contracts/pets/api";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { ItemTile } from "@/components/items/item-tile";
import {
	ListButton,
	type PriceLimit,
	priceError,
	priceLimit,
} from "@/components/market/sell/price-field";
import { feeText } from "@/components/market/sell/sell-now-offer";
import { ShelfGate } from "@/components/market/sell/shelf-gate";
import type { InventoryEntry, Items } from "@/components/market/types";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { useShelves } from "@/components/market/use-shelves";
import { QueryError } from "@/components/site/query-state";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { choiceOf, nameOf } from "../pet-choice";
import { useSellPets } from "./mine-api";

const PRICE_INPUT = {
	inputMode: "decimal",
	min: "0.01",
	placeholder: "9.99",
	step: "0.01",
	type: "number",
} as const;

interface Row {
	/** Id of its price field. */
	field: string;
	limit: PriceLimit;
	own: OwnPet;
	price: string;
	/** Why it can't be sold, or null. */
	refusal: string | null;
}

function PetRow({
	error,
	invalid,
	onPrice,
	onRemove,
	row: { field, limit, own, price, refusal },
}: {
	error: ReactNode;
	invalid: { "aria-describedby"?: string; "aria-invalid"?: true };
	onPrice: (price: string) => void;
	onRemove: () => void;
	row: Row;
}) {
	const name = nameOf(own);
	return (
		<li className="flex items-start gap-3 py-2.5">
			<ItemTile
				item={choiceOf(own)}
				preview={false}
				size={56}
				tooltip={false}
			/>
			<div className="min-w-0 flex-1 space-y-1">
				<Label className="wrap-anywhere" htmlFor={field}>
					{name}, level {own.level}
				</Label>
				{refusal ? (
					<p className="text-destructive text-sm" id={field} tabIndex={-1}>
						{refusal}
					</p>
				) : (
					<>
						<Input
							{...PRICE_INPUT}
							className="tabular-nums sm:max-w-40"
							id={field}
							onChange={(event) => onPrice(event.target.value)}
							value={price}
							{...invalid}
						/>
						{limit.capNote ? (
							<p className="text-muted-foreground text-xs">
								<CurrencyText>{limit.capNote}</CurrencyText>
							</p>
						) : null}
					</>
				)}
				{error}
			</div>
			<Button
				aria-label={`Don't sell ${name}`}
				onClick={onRemove}
				size="icon-sm"
				type="button"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</li>
	);
}

/** One price typed once, for every pet in the list. */
function OnePrice({ onUse }: { onUse: (price: string) => void }) {
	const id = useId();
	const [price, setPrice] = useState("");
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>The same price for all ($)</Label>
			<div className="flex gap-2">
				<Input
					{...PRICE_INPUT}
					className="tabular-nums sm:max-w-40"
					id={id}
					onChange={(event) => setPrice(event.target.value)}
					value={price}
				/>
				<Button
					disabled={!(Number(price) > 0)}
					onClick={() => onUse(price)}
					type="button"
					variant="outline"
				>
					Use for all
				</Button>
			</div>
		</div>
	);
}

/** Every pet needs a free shelf of its own. */
function TooMany({
	free,
	id,
	onKeep,
}: {
	free: number;
	id: string;
	onKeep: () => void;
}) {
	return (
		<div
			className="flex flex-wrap items-center gap-2 rounded-xl bg-warning/15 px-3 py-2 text-sm outline-none"
			id={id}
			role="status"
			tabIndex={-1}
		>
			You have {countLabel(free, "free shelf", "free shelves")} for these pets.
			<Button onClick={onKeep} size="xs" type="button" variant="outline">
				Keep the first {free}
			</Button>
		</div>
	);
}

function SellForm({
	entries,
	free,
	onStarted,
	pets,
}: {
	/** What the Market says about each copy the player has. */
	entries: ReadonlyMap<string, InventoryEntry>;
	/** Shelves that are free; null while that is not known. */
	free: number | null;
	onStarted: () => void;
	pets: readonly OwnPet[];
}) {
	const t = useT();
	const id = useId();
	const form = useFormErrors();
	const sell = useSellPets(onStarted);
	const [left, setLeft] = useState<readonly OwnPet[]>(pets);
	const [prices, setPrices] = useState<Readonly<Record<string, string>>>({});
	const roomId = `${id}-room`;
	const rows = left.map((own): Row => {
		const entry = entries.get(own.id);
		const price = prices[own.id] ?? "";
		return {
			field: `${id}-${own.id}`,
			limit: priceLimit(entry ?? null, price, false, t),
			own,
			price,
			refusal: entry
				? (entry.refusals?.market ?? null)
				: "This pet is no longer in your inventory.",
		};
	});
	/** The free shelves, when these pets need more. */
	const room = free !== null && rows.length > free ? free : null;
	const errors = () => ({
		...Object.fromEntries(
			rows.map(({ field, limit, price, refusal }) => [
				field,
				refusal
					? "Take this pet out of the list."
					: priceError(price, false, limit, t),
			])
		),
		[roomId]: room === null ? null : "Each pet needs a free shelf.",
	});
	const send = () =>
		sell.mutate(
			rows.flatMap(({ limit: { cents }, own }) =>
				cents === null ? [] : [{ id: own.id, priceCents: cents }]
			)
		);
	const total = rows.reduce((sum, { limit }) => sum + (limit.cents ?? 0), 0);
	if (rows.length === 0) {
		return (
			<p className="text-muted-foreground text-sm">
				No pet is left in the list. Close this and pick some.
			</p>
		);
	}
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(send, errors)}
		>
			{rows.length > 1 ? (
				<OnePrice
					onUse={(price) => {
						setPrices(Object.fromEntries(left.map((own) => [own.id, price])));
						for (const { field } of rows) {
							form.clear(field);
						}
					}}
				/>
			) : null}
			{room === null ? null : (
				<TooMany
					free={room}
					id={roomId}
					onKeep={() => {
						setLeft(left.slice(0, room));
						form.clear(roomId);
					}}
				/>
			)}
			{form.error(roomId)}
			<ul aria-label="Pets to sell" className="divide-y">
				{rows.map((row) => (
					<PetRow
						error={form.error(row.field)}
						invalid={form.invalid(row.field)}
						key={row.own.id}
						onPrice={(price) => {
							setPrices((before) => ({ ...before, [row.own.id]: price }));
							form.clear(row.field);
						}}
						onRemove={() =>
							setLeft((before) => before.filter((own) => own.id !== row.own.id))
						}
						row={row}
					/>
				))}
			</ul>
			{free === null ? null : (
				<p className="text-muted-foreground text-xs">
					Each pet uses one shelf. You have{" "}
					{countLabel(free, "free shelf", "free shelves")}.
				</p>
			)}
			<ListButton
				label={
					<>
						List {countLabel(rows.length, "pet")}
						{total > 0 ? (
							<>
								{" for "}
								<Credits cents={total} />
							</>
						) : null}
					</>
				}
				pending={sell.isPending}
			/>
		</form>
	);
}

export function SellPetsDialog({
	kept,
	onOpenChange,
	onStarted,
	pets,
}: {
	/** Why some of the picked pets are not in the list. */
	kept: string | null;
	onOpenChange: (open: boolean) => void;
	/** The job runs: the toast follows it. */
	onStarted: () => void;
	pets: readonly OwnPet[];
}) {
	const t = useT();
	const shelves = useShelves();
	const inventory = useQuery({
		queryFn: () => api.get<Items<InventoryEntry>>("/api/market/inventory"),
		queryKey: [...MARKET_KEY, "inventory"],
	});
	const { usage } = shelves;
	return (
		<Dialog onOpenChange={onOpenChange} open>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Sell your pets</DialogTitle>
					<DialogDescription>
						Each pet leaves your inventory while it is listed. Remove a listing
						any time to get the pet back. {feeText(t)}.
					</DialogDescription>
				</DialogHeader>
				{kept ? <p className="text-sm">{kept}</p> : null}
				<ShelfGate onClose={() => onOpenChange(false)} shelves={shelves}>
					{inventory.data ? (
						<SellForm
							entries={
								new Map(
									inventory.data.items.map((entry) => [
										entry.inventoryItemId,
										entry,
									])
								)
							}
							free={usage ? usage.total - usage.used : null}
							onStarted={onStarted}
							pets={pets}
						/>
					) : null}
					{inventory.error && !inventory.data ? (
						<QueryError
							error={inventory.error}
							onRetry={() => inventory.refetch()}
							title="Couldn't load the prices"
						/>
					) : null}
					{inventory.isPending ? <Skeleton className="h-48 w-full" /> : null}
				</ShelfGate>
			</DialogContent>
		</Dialog>
	);
}
