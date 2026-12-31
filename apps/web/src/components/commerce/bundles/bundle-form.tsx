"use client";

import {
	type AdminBundle,
	BUNDLE_LIMITS,
	type BundleInput,
	type BundleItemRow,
} from "@hype/contracts/shop-bundles";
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
import { Textarea } from "@hype/ui/components/textarea";
import { XIcon } from "lucide-react";
import { useId, useState } from "react";

import { Credits } from "@/components/core/num";
import {
	ItemLine,
	itemName,
} from "@/components/supply/admin/rotation/item-line";
import {
	type FieldWiring,
	NumField,
	ShelfSwitch,
} from "@/components/supply/admin/rotation/settings-fields";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useFormErrors } from "@/hooks/use-form-errors";
import { storedMeanwhile } from "@/lib/edit-conflict";
import { isSubmitEnter } from "@/lib/keys";

import {
	type BundleDraft,
	bundleEditOf,
	bundleInputOf,
	type DraftItem,
	draftFullPrice,
	draftOf,
	draftProblems,
	fieldsOf,
} from "./bundle-draft";
import { useBundleItemSearch, useSaveBundle } from "./use-bundles-admin";

function RowPrice({ price }: { price: number | null }) {
	return (
		<p className="text-muted-foreground text-xs">
			{price === null ? "Not sold in the shop" : <Credits cents={price} />}
		</p>
	);
}

/** The items so far, each with its count and a remove button. */
function DraftItems({
	fixed,
	items,
	onChange,
}: {
	/** A theme's set: its items follow the theme. */
	fixed: boolean;
	items: DraftItem[];
	onChange: (items: DraftItem[]) => void;
}) {
	return (
		<ul className="space-y-1">
			{items.map((item) => (
				<li
					className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint p-2"
					key={item.id}
				>
					<ItemLine item={item}>
						<RowPrice price={item.price} />
					</ItemLine>
					{fixed ? null : (
						<div className="ml-auto flex items-center gap-1.5">
							<Input
								aria-label={`How many of ${itemName(item)}`}
								autoComplete="off"
								className="w-16 tabular-nums"
								inputMode="numeric"
								onChange={(e) => {
									const quantity = e.target.value;
									onChange(
										items.map((other) =>
											other.id === item.id ? { ...other, quantity } : other
										)
									);
								}}
								value={item.quantity}
							/>
							<Button
								aria-label={`Remove ${itemName(item)}`}
								onClick={() =>
									onChange(items.filter(({ id }) => id !== item.id))
								}
								size="icon-sm"
								type="button"
								variant="ghost"
							>
								<XIcon />
							</Button>
						</div>
					)}
				</li>
			))}
		</ul>
	);
}

/** Find an item to add. */
function ItemSearch({
	chosen,
	onAdd,
	wiring,
}: {
	chosen: ReadonlySet<string>;
	onAdd: (item: BundleItemRow) => void;
	wiring: FieldWiring;
}) {
	// What is wrong with the items is said here: it is their one field.
	const searchId = wiring.id("items");
	const full = chosen.size >= BUNDLE_LIMITS.items;
	const [query, setQuery] = useState("");
	const q = useDebouncedValue(query.trim(), 300);
	const search = useBundleItemSearch(q);
	const items = (search.data?.items ?? []).filter(({ id }) => !chosen.has(id));
	return (
		<div className="space-y-2">
			<div className="space-y-1">
				<Label htmlFor={searchId}>Find an item to add</Label>
				<Input
					aria-describedby={`${searchId}-hint`}
					autoComplete="off"
					id={searchId}
					onChange={(e) => setQuery(e.target.value)}
					onKeyDown={(e) => {
						// Enter in the search must not save the bundle.
						if (isSubmitEnter(e)) {
							e.preventDefault();
						}
					}}
					value={query}
					{...wiring.invalid("items")}
				/>
				{wiring.error("items")}
				<p className="text-muted-foreground text-xs" id={`${searchId}-hint`}>
					{full
						? `A bundle holds ${BUNDLE_LIMITS.items} different items at most.`
						: "Type at least 3 letters of the name."}
				</p>
			</div>
			{q.length >= 3 ? (
				<ul className="space-y-1">
					{search.isPending ? (
						<li className="p-2 text-muted-foreground text-xs">Searching</li>
					) : null}
					{search.error ? (
						<li className="p-2 text-destructive text-xs">
							The search failed. Type again to retry.
						</li>
					) : null}
					{search.data && items.length === 0 ? (
						<li className="p-2 text-muted-foreground text-xs">
							No item matches.
						</li>
					) : null}
					{items.map((item) => (
						<li
							className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint p-2"
							key={item.id}
						>
							<ItemLine item={item}>
								<RowPrice price={item.price} />
							</ItemLine>
							<Button
								aria-label={`Add ${itemName(item)}`}
								className="ml-auto"
								disabled={full || item.price === null}
								onClick={() => onAdd(item)}
								size="sm"
								type="button"
							>
								Add
							</Button>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}

/** Make or change a bundle. Mount it with a key of the bundle it edits. */
export function BundleForm({
	bundle,
	onClose,
}: {
	/** Null: a new one. */
	bundle: AdminBundle | null;
	onClose: () => void;
}) {
	const base = useId();
	const form = useFormErrors();
	const save = useSaveBundle(bundle?.id ?? null);
	// The list can load again while the form is open; the draft does not follow.
	const [draft, setDraft] = useState(() => draftOf(bundle));
	const [opened, setOpened] = useState(() => fieldsOf(draft));
	const change = (patch: Partial<BundleDraft>) =>
		setDraft((d) => ({ ...d, ...patch }));
	const id = (path: string) => `${base}-${path}`;
	const wiring: FieldWiring = {
		clear: (path) => form.clear(id(path)),
		error: (path) => form.error(id(path)),
		id,
		invalid: (path) => form.invalid(id(path)),
	};
	const setItems = (items: DraftItem[]) => {
		change({ items });
		wiring.clear("items");
	};
	const checks = () =>
		Object.fromEntries(
			Object.entries(draftProblems(draft)).map(([path, text]) => [
				id(path),
				text,
			])
		);
	const submit = () => {
		const input = bundle ? bundleEditOf(draft, opened) : bundleInputOf(draft);
		if (!input) {
			return;
		}
		if (Object.keys(input).length === 0) {
			onClose();
			return;
		}
		save.mutate(input, {
			onError: (error) => {
				// Somebody else was faster: the next save starts from their values.
				const stored = storedMeanwhile<BundleInput>(error);
				if (stored) {
					setOpened((values) => ({ ...values, ...stored }));
				}
			},
			onSuccess: onClose,
		});
	};
	const isTheme = Boolean(bundle?.theme);
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open
		>
			<DialogContent className="sm:max-w-xl">
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(submit, checks)}
				>
					<DialogHeader>
						<DialogTitle>
							{bundle ? `Edit ${bundle.name}` : "New bundle"}
						</DialogTitle>
						<DialogDescription>
							{isTheme
								? "The set of a profile theme. Its items follow the theme."
								: "Shop items sold together for less than one by one."}
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-1">
						<Label htmlFor={id("name")}>Name</Label>
						<Input
							autoComplete="off"
							id={id("name")}
							onChange={(e) => {
								change({ name: e.target.value });
								wiring.clear("name");
							}}
							value={draft.name}
							{...wiring.invalid("name")}
						/>
						{wiring.error("name")}
					</div>
					<div className="space-y-1">
						<Label htmlFor={id("description")}>Description</Label>
						<Textarea
							id={id("description")}
							onChange={(e) => {
								change({ description: e.target.value });
								wiring.clear("description");
							}}
							rows={2}
							value={draft.description}
							{...wiring.invalid("description")}
						/>
						{wiring.error("description")}
					</div>
					<fieldset className="space-y-2">
						<legend className="font-medium text-sm">
							Items{" "}
							<span className="font-normal text-muted-foreground tabular-nums">
								{draft.items.length} of {BUNDLE_LIMITS.items}
							</span>
						</legend>
						<DraftItems
							fixed={isTheme}
							items={draft.items}
							onChange={setItems}
						/>
						{isTheme ? null : (
							<ItemSearch
								chosen={new Set(draft.items.map((item) => item.id))}
								onAdd={(item) =>
									setItems([...draft.items, { ...item, quantity: "1" }])
								}
								wiring={wiring}
							/>
						)}
					</fieldset>
					<div className="space-y-1">
						<NumField
							label="Price in credits"
							money
							onChange={(price) => change({ price })}
							path="price"
							value={draft.price}
							wiring={wiring}
						/>
						<p className="text-muted-foreground text-xs">
							One by one it costs <Credits cents={draftFullPrice(draft)} />{" "}
							today. The bundle must cost less than its items without a sale.
						</p>
					</div>
					<ShelfSwitch
						checked={draft.active}
						id={id("active")}
						label="On sale in the shop"
						onChange={(active) => change({ active })}
					/>
					{form.summary()}
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Cancel
						</Button>
						<Button busy={save.isPending} type="submit">
							Save the bundle
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
