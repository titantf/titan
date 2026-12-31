"use client";

import type { ItemDef } from "@hype/contracts/inventory";
import type {
	BundleItemRow,
	BundleItemSearch,
} from "@hype/contracts/shop-bundles";
import {
	VOUCHER_CODE_MAX_LENGTH,
	VOUCHER_KINDS,
	VOUCHER_LIMITS,
	type VoucherKind,
} from "@hype/contracts/voucher-discount";
import type {
	AdminVoucher,
	VoucherCreate,
} from "@hype/contracts/vouchers-admin";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DicesIcon, SearchIcon, XIcon } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { FilterChips } from "@/components/admin/kit/controls";
import { AmountPicker } from "@/components/admin/pickers/amount-picker";
import type { DurationChoice } from "@/components/admin/pickers/duration";
import { DurationPicker } from "@/components/admin/pickers/duration-picker";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { LabeledField } from "@/components/core/labeled-field";
import {
	CatalogPick,
	CatalogPickerDialog,
	fromDef,
} from "@/components/items/picker/catalog-pick";
import type { PickerItem } from "@/components/items/picker/item-picker";
import { itemName } from "@/components/supply/admin/rotation/item-line";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { toastError } from "../use-api-error";
import { coversText, discountText } from "../voucher-text";
import { randomCode, USES_PRESETS } from "./grant-rules";
import {
	buildVoucher,
	KIND_LABEL,
	SOURCE_LABEL,
	VALUE_PRESETS,
	VOUCHER_SOURCES,
	type VoucherSource,
} from "./voucher-rules";

export const VOUCHERS_ADMIN_KEY = ["commerce", "admin", "vouchers"] as const;
export const VOUCHERS_ADMIN_PATH = "/api/commerce/admin/vouchers";

const MIN_SEARCH = 3;
const COVERS = [
	{ label: "Every item", value: "all" },
	{ label: "Chosen items", value: "some" },
] as const;

interface Draft {
	code: string;
	/** The items it counts for; null is every item of the shop. */
	covers: BundleItemRow[] | null;
	item: ItemDef | null;
	kind: VoucherKind;
	name: string;
	source: VoucherSource;
	uses: string;
	validity: DurationChoice;
	value: string;
}

const EMPTY: Draft = {
	code: "",
	covers: null,
	item: null,
	kind: "percent",
	name: "",
	source: "code",
	uses: "0",
	validity: "1m",
	value: "",
};

type Change = (patch: Partial<Draft>) => void;

const searchCatalog = async (q: string) => {
	const { items } = await api.get<{ items: ItemDef[] }>(
		"/api/inventory/admin/catalog",
		{ q }
	);
	return items;
};

const searchShop = async (q: string) => {
	const { items } = await api.get<BundleItemSearch>(
		"/api/commerce/admin/bundles/items",
		{ q }
	);
	return items;
};

const shopPickerItem = (row: BundleItemRow): PickerItem => ({
	blocked: row.price === null ? "Not sold in the shop" : null,
	id: row.id,
	image: row.image,
	itemId: row.id,
	name: row.name,
	quality: row.quality,
	type: row.type,
	valueCents: row.price,
});

/** The code with its uses, or the item whose copies are the voucher. */
function SourceFields({ change, draft }: { change: Change; draft: Draft }) {
	return (
		<div className="space-y-4">
			<fieldset>
				<legend className="mb-1.5 font-medium text-sm">The voucher is</legend>
				<FilterChips
					label="The voucher is"
					onChange={(source: VoucherSource) => change({ source })}
					options={VOUCHER_SOURCES.map((value) => ({
						label: SOURCE_LABEL[value],
						value,
					}))}
					value={draft.source}
				/>
			</fieldset>
			{draft.source === "code" ? (
				<div className="grid gap-4 md:grid-cols-2">
					<LabeledField label="Code (each player can use it once)">
						{(id) => (
							<div className="flex max-w-sm gap-2">
								<Input
									autoCapitalize="off"
									autoComplete="off"
									className="tracking-wide"
									id={id}
									maxLength={VOUCHER_CODE_MAX_LENGTH}
									onChange={(e) => change({ code: e.target.value })}
									spellCheck={false}
									value={draft.code}
								/>
								<Button
									onClick={() => change({ code: randomCode() })}
									type="button"
									variant="secondary"
								>
									<DicesIcon aria-hidden />
									Random
								</Button>
							</div>
						)}
					</LabeledField>
					<AmountPicker
						label="Purchases in all"
						onChange={(uses) => change({ uses })}
						presets={USES_PRESETS}
						value={draft.uses}
					/>
				</div>
			) : (
				<div className="space-y-1.5">
					<CatalogPick
						description="Search the catalogue by name."
						id="voucher-item"
						label="Item"
						minSearch={MIN_SEARCH}
						onPick={(item) => change({ item })}
						queryKey={(q) => ["inventory", "admin-catalog", q]}
						search={searchCatalog}
						summary={
							draft.item ? (
								<span className="text-sm">{itemName(draft.item)}</span>
							) : null
						}
						title="Pick the voucher item"
						toItem={fromDef}
						value={draft.item}
					/>
					<p className="text-muted-foreground text-xs">
						Everyone who owns this item can use it in the cart. Each purchase
						uses up one copy.
					</p>
				</div>
			)}
		</div>
	);
}

/** Every shop item, or the ones picked here. */
function CoversFields({ change, draft }: { change: Change; draft: Draft }) {
	const [open, setOpen] = useState(false);
	const { covers } = draft;
	const picked = useMemo(() => (covers ?? []).map(({ id }) => id), [covers]);
	const toggle = (row: BundleItemRow) => {
		const rows = covers ?? [];
		if (picked.includes(row.id)) {
			change({ covers: rows.filter(({ id }) => id !== row.id) });
		} else if (rows.length < VOUCHER_LIMITS.items) {
			change({ covers: [...rows, row] });
		} else {
			toast.error(`Pick at most ${VOUCHER_LIMITS.items} items.`);
		}
	};
	return (
		<fieldset className="min-w-0 space-y-2">
			<legend className="mb-1.5 font-medium text-sm">It counts for</legend>
			<FilterChips
				label="It counts for"
				onChange={(next: "all" | "some") =>
					change({ covers: next === "all" ? null : [] })
				}
				options={COVERS}
				value={covers ? "some" : "all"}
			/>
			{covers ? (
				<>
					{covers.length > 0 ? (
						<ul className="flex flex-wrap gap-1.5">
							{covers.map((row) => (
								<li key={row.id}>
									<Button
										aria-label={`Remove ${itemName(row)}`}
										className="h-auto min-h-9 max-w-full whitespace-normal"
										onClick={() => toggle(row)}
										size="sm"
										type="button"
										variant="secondary"
									>
										{itemName(row)}
										<XIcon aria-hidden />
									</Button>
								</li>
							))}
						</ul>
					) : null}
					<Button
						onClick={() => setOpen(true)}
						type="button"
						variant="secondary"
					>
						<SearchIcon aria-hidden />
						Add items
					</Button>
					<CatalogPickerDialog
						description="Search the shop's items by name. Tap one again to drop it."
						footer={`${covers.length} of ${VOUCHER_LIMITS.items} picked`}
						minSearch={MIN_SEARCH}
						onOpenChange={setOpen}
						onToggle={toggle}
						open={open}
						picked={picked}
						pickedItems={covers}
						queryKey={(q) => [
							"commerce",
							"admin",
							"bundles",
							"items",
							q,
							"rows",
						]}
						search={searchShop}
						title="Items the voucher counts for"
						toItem={shopPickerItem}
					/>
				</>
			) : null}
		</fieldset>
	);
}

/** What will be made, for the confirm step. */
const summaryOf = (body: VoucherCreate, { covers, item }: Draft): string => {
	const what = item && body.itemId ? `the item ${itemName(item)}` : body.code;
	const ends = formatViewerDateTime(
		new Date(Date.now() + body.validSeconds * 1000)
	);
	const names = (covers ?? []).map((row) => ({ name: itemName(row) }));
	return `${discountText(body)} with ${what}. ${coversText(names)}. It ends on ${ends}. You can end it earlier, but not change it.`;
};

/** Root: make a voucher (#202). Confirmed before saving. */
export function VoucherForm() {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [draft, setDraft] = useState(EMPTY);
	const [pending, setPending] = useState<VoucherCreate | null>(null);
	const [confirming, setConfirming] = useState(false);
	const change: Change = (patch) => setDraft((d) => ({ ...d, ...patch }));

	const create = useMutation({
		mutationFn: (body: VoucherCreate) =>
			api.post<AdminVoucher>(VOUCHERS_ADMIN_PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (e) => {
			attempt.settle(e);
			toastError(e);
		},
		onSuccess: async (res) => {
			attempt.reset();
			setDraft(EMPTY);
			toast.success(`Voucher ${res.name} added`);
			await queryClient.invalidateQueries({ queryKey: VOUCHERS_ADMIN_KEY });
		},
	});

	const onSubmit = (e: FormEvent) => {
		e.preventDefault();
		const { covers, item, ...typed } = draft;
		const built = buildVoucher(
			{
				...typed,
				itemId: item ? item.itemId : null,
				itemIds: covers ? covers.map(({ id }) => id) : null,
			},
			new Date()
		);
		if ("invalid" in built) {
			toast.error(built.invalid);
			return;
		}
		setPending(built.body);
		setConfirming(true);
	};

	return (
		<form className="space-y-5 rounded-lg bg-tint p-3" onSubmit={onSubmit}>
			<LabeledField label="Name (players see it)">
				{(id) => (
					<Input
						autoComplete="off"
						className="max-w-sm"
						id={id}
						maxLength={VOUCHER_LIMITS.name}
						onChange={(e) => change({ name: e.target.value })}
						value={draft.name}
					/>
				)}
			</LabeledField>
			<SourceFields change={change} draft={draft} />
			<div className="grid gap-5 md:grid-cols-2">
				<div className="space-y-3">
					<fieldset>
						<legend className="mb-1.5 font-medium text-sm">Discount</legend>
						<FilterChips
							label="Discount"
							onChange={(kind: VoucherKind) => change({ kind, value: "" })}
							options={VOUCHER_KINDS.map((value) => ({
								label: KIND_LABEL[value],
								value,
							}))}
							value={draft.kind}
						/>
					</fieldset>
					<AmountPicker
						decimal={draft.kind === "fixed"}
						key={draft.kind}
						label={draft.kind === "fixed" ? "Credits off" : "Percent off"}
						onChange={(value) => change({ value })}
						prefix={draft.kind === "fixed" ? "$" : undefined}
						presets={VALUE_PRESETS[draft.kind]}
						value={draft.value}
					/>
				</div>
				<DurationPicker
					label="Works for"
					onChange={(validity) => change({ validity })}
					value={draft.validity}
				/>
			</div>
			<CoversFields change={change} draft={draft} />
			<Button busy={create.isPending} type="submit">
				Add voucher
			</Button>
			<ConfirmDialog
				confirmLabel="Add voucher"
				description={pending ? summaryOf(pending, draft) : ""}
				onConfirm={() => {
					if (pending) {
						create.mutate(pending);
					}
				}}
				onOpenChange={setConfirming}
				open={confirming}
				title="Add this voucher?"
			/>
		</form>
	);
}
