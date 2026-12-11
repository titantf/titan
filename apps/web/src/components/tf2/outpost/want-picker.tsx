"use client";

// The Wants side's picker: any TF2 item from the catalog (in a quality, or
// any), a price in keys and metal, or offers in the trader's own words.

import type { CatalogItem, Quality } from "@hype/contracts/tf2-trading";
import {
	MAX_OFFERS_TEXT,
	MAX_PRICE_KEYS,
	priceSchema,
	QUALITIES,
	QUALITY_NAMES,
	refinedToScrap,
	tradeTextSchema,
} from "@hype/contracts/tf2-trading";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { useQuery } from "@tanstack/react-query";
import type { FormEvent, ReactNode } from "react";
import { useState } from "react";

import { SkeletonOf } from "@/components/site/skullet";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { searchCatalog } from "@/lib/tf2/trading";

import { Choice } from "../choice";
import { MAX_ITEM_SEARCH } from "./outpost-address";
import { SAMPLE_CATALOG_ITEMS } from "./outpost-sample";
import type { DraftWant } from "./post-draft";
import { qualityColor } from "./qualities";
import { tradeError } from "./trade-errors";
import { TradeTile } from "./trade-tile";
import { OUTPOST_KEY } from "./use-trades";

const KINDS = [
	{ id: "item", name: "Item" },
	{ id: "currency", name: "Keys and metal" },
	{ id: "offers", name: "Offers" },
] as const;
type Kind = (typeof KINDS)[number]["id"];

const offersSchema = tradeTextSchema(MAX_OFFERS_TEXT, 1);
const MAX_RESULTS = 50;

function Problem({ children }: { children: ReactNode }) {
	return children ? (
		<p className="text-destructive text-sm" role="alert">
			{children}
		</p>
	) : null;
}

function ItemWant({ onPick }: { onPick: (want: DraftWant) => void }) {
	const [search, setSearch] = useState("");
	const [quality, setQuality] = useState<Quality | "">("");
	const q = useDebouncedValue(search.trim(), 300);
	const found = useQuery({
		enabled: q.length > 0,
		queryFn: () => searchCatalog({ limit: MAX_RESULTS, q }),
		queryKey: [...OUTPOST_KEY, "catalog", q],
		staleTime: 5 * 60_000,
	});
	const items: readonly CatalogItem[] = q ? (found.data ?? []) : [];
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap gap-2">
				<Input
					aria-label="Search every TF2 item"
					autoFocus
					className="min-w-0 flex-1 basis-48"
					maxLength={MAX_ITEM_SEARCH}
					onChange={(event) => setSearch(event.target.value)}
					placeholder="Search every TF2 item"
					type="search"
					value={search}
				/>
				<NativeSelect
					aria-label="Quality"
					onChange={(event) =>
						setQuality(
							QUALITIES.find((known) => known === event.target.value) ?? ""
						)
					}
					value={quality}
				>
					<option value="">Any quality</option>
					{QUALITIES.map((id) => (
						<option key={id} value={id}>
							{QUALITY_NAMES[id]}
						</option>
					))}
				</NativeSelect>
			</div>
			{found.error ? (
				<Problem>
					{tradeError(found.error, "Couldn't search the items.")}
				</Problem>
			) : null}
			{q && found.data && items.length === 0 ? (
				<p className="text-muted-foreground text-sm">No item by that name.</p>
			) : null}
			{(q && found.isPending) || items.length > 0 ? (
				<SkeletonOf
					data={found.isPending ? null : items}
					label="Searching the items"
					sample={SAMPLE_CATALOG_ITEMS}
				>
					{(results) => (
						<ul className="grid max-h-[46vh] gap-1 overflow-y-auto overscroll-contain sm:grid-cols-2">
							{results.map((item) => (
								<li key={item.defindex}>
									<button
										className="hover:bg-accent focus-visible:ring-ring flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors outline-none focus-visible:ring-3"
										onClick={() =>
											onPick({ item, kind: "item", quality: quality || null })
										}
										type="button"
									>
										<span className="w-11 shrink-0">
											<TradeTile
												src={item.iconUrl}
												tone={qualityColor(quality || undefined)}
											/>
										</span>
										<span className="min-w-0 truncate text-sm font-medium">
											{item.name}
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</SkeletonOf>
			) : null}
		</div>
	);
}

function PriceWant({ onPick }: { onPick: (want: DraftWant) => void }) {
	const [keys, setKeys] = useState("");
	const [refined, setRefined] = useState("");
	const [problem, setProblem] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		const scrap = refined.trim() ? refinedToScrap(refined) : 0;
		if (scrap === undefined) {
			setProblem("Write metal in refined, as in 1.33 or 0.11.");
			return;
		}
		const price = priceSchema.safeParse({
			keys: keys.trim() ? Number(keys) : 0,
			scrap,
		});
		if (!price.success) {
			setProblem("Name at least one key or some metal.");
			return;
		}
		onPick({ kind: "currency", price: price.data });
	};
	return (
		<form className="space-y-3" onSubmit={submit}>
			<div className="grid grid-cols-2 gap-2">
				<Input
					aria-label="Keys"
					autoFocus
					inputMode="numeric"
					max={MAX_PRICE_KEYS}
					min={0}
					onChange={(event) => setKeys(event.target.value)}
					placeholder="Keys"
					step={1}
					type="number"
					value={keys}
				/>
				<Input
					aria-label="Refined metal"
					inputMode="decimal"
					onChange={(event) => setRefined(event.target.value)}
					placeholder="Refined, as in 1.33"
					value={refined}
				/>
			</div>
			<Problem>{problem}</Problem>
			<Button type="submit">Add price</Button>
		</form>
	);
}

function OffersWant({ onPick }: { onPick: (want: DraftWant) => void }) {
	const [text, setText] = useState("");
	const [problem, setProblem] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		const checked = offersSchema.safeParse(text);
		if (!checked.success) {
			setProblem(checked.error.issues[0]?.message ?? "Write what you take.");
			return;
		}
		onPick({ kind: "offers", text: checked.data });
	};
	return (
		<form className="space-y-3" onSubmit={submit}>
			<Input
				aria-label="What offers you take"
				autoFocus
				maxLength={MAX_OFFERS_TEXT}
				onChange={(event) => setText(event.target.value)}
				placeholder="Offers, any craft hat, unusual overpay"
				value={text}
			/>
			<Problem>{problem}</Problem>
			<Button disabled={!text.trim()} type="submit">
				Add offers
			</Button>
		</form>
	);
}

export function WantPicker({
	onOpenChange,
	onPick,
	open,
}: {
	onOpenChange: (open: boolean) => void;
	/** Adds the want and closes the picker. */
	onPick: (want: DraftWant) => void;
	open: boolean;
}) {
	const [kind, setKind] = useState<Kind>("item");
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>What you want</DialogTitle>
				</DialogHeader>
				{/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields */}
				<div aria-label="Kind" className="flex flex-wrap gap-1.5" role="group">
					{KINDS.map((entry) => (
						<Choice
							className="h-9 px-3 text-sm font-medium"
							key={entry.id}
							on={kind === entry.id}
							onClick={() => setKind(entry.id)}
						>
							{entry.name}
						</Choice>
					))}
				</div>
				{kind === "item" ? <ItemWant onPick={onPick} /> : null}
				{kind === "currency" ? <PriceWant onPick={onPick} /> : null}
				{kind === "offers" ? <OffersWant onPick={onPick} /> : null}
			</DialogContent>
		</Dialog>
	);
}
