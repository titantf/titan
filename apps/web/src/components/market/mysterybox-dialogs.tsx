"use client";

import {
	MYSTERYBOX_MAX_ITEMS,
	MYSTERYBOX_MESSAGE_MAX,
	MYSTERYBOX_NAME_MAX,
} from "@hype/contracts/market-limits";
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
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { ItemPicker } from "@/components/items/picker/item-picker";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { draftKey } from "@/lib/form-draft";
import { isSubmitEnter } from "@/lib/keys";

import { marketPickerItem, shopPrice } from "./market-picker";
import { PackingBox, SEAL_MS, stillPage } from "./mysterybox-pack";
import type { CreateMysteryboxBody, Items, StakeItem } from "./types";
import { MARKET_KEY, useMarketAction } from "./use-market-action";

const MAX_ITEMS = MYSTERYBOX_MAX_ITEMS;

/** A new bundle: name, message, price and the items, packed in a box. */
export function CreateMysteryboxDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const t = useT();
	const [name, setName] = useState("");
	const [message, setMessage] = useState("");
	const [price, setPrice] = useState("");
	const [selected, setSelected] = useState<string[]>([]);
	const { data: me } = useMe();
	const clearDraft = useKeptDraft(
		draftKey("market-bundle", me?.user.id),
		{ message, name, price, selected },
		(kept) => {
			setMessage(kept.message);
			setName(kept.name);
			setPrice(kept.price);
			setSelected(kept.selected);
		}
	);
	const stake = useQuery({
		enabled: open,
		queryFn: () =>
			api.get<Items<StakeItem>>("/api/market/mysteryboxes/stake-items"),
		queryKey: [...MARKET_KEY, "stake-items"],
	});
	// Where a picked item was on screen, for its flight into the box.
	const origins = useRef(new Map<string, DOMRect>());
	// The box is created: it closes and is taped before the dialog goes.
	const [sealed, setSealed] = useState(false);
	const sealTimer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(sealTimer.current), []);
	const attempt = useAttemptKey();
	const create = useMarketAction(
		(vars: CreateMysteryboxBody) =>
			api.post<{ id: string }>("/api/market/mysteryboxes", vars, {
				idempotencyKey: attempt.keyFor(vars),
			}),
		{
			onSuccess: () => {
				attempt.reset();
				clearDraft();
				setSealed(true);
				sealTimer.current = window.setTimeout(
					() => {
						setName("");
						setMessage("");
						setPrice("");
						setSelected([]);
						setSealed(false);
						onOpenChange(false);
					},
					stillPage() ? 0 : SEAL_MS
				);
			},
			success: () => t("Your bundle is now for sale."),
		}
	);
	// Every item seen so far: a packed item stays known after the inventory
	// reloads without it, but only while the box is created and sealed. At any
	// other time it was sold or traded elsewhere: a bundle with it is refused.
	const packing = create.isPending || sealed;
	const known = useRef(new Map<string, StakeItem>());
	const packed = useMemo(() => {
		for (const b of stake.data?.items ?? []) {
			known.current.set(b.id, b);
		}
		const here = new Set(stake.data?.items.map((b) => b.id));
		return selected.flatMap((id) =>
			packing || here.has(id) ? (known.current.get(id) ?? []) : []
		);
	}, [packing, stake.data, selected]);
	// A kept draft can name items that left the inventory since.
	const chosen = useMemo(() => packed.map((b) => b.id), [packed]);
	const items = useMemo(
		() => stake.data?.items.map((b) => marketPickerItem(b.id, b.item)),
		[stake.data]
	);
	// The tile last pressed in the picker: where the item flies from.
	const picker = useRef<HTMLDivElement>(null);
	const pressed = useRef<DOMRect | null>(null);
	useEffect(() => {
		const node = picker.current;
		if (!node) {
			return;
		}
		const press = (e: MouseEvent) => {
			const tile = (e.target as Element | null)?.closest("button");
			pressed.current = tile?.getBoundingClientRect() ?? null;
		};
		node.addEventListener("click", press, true);
		return () => node.removeEventListener("click", press, true);
	});
	const toggle = (id: string) => {
		if (sealed) {
			return;
		}
		if (selected.includes(id)) {
			setSelected((s) => s.filter((x) => x !== id));
			return;
		}
		if (chosen.length >= MAX_ITEMS) {
			return;
		}
		if (pressed.current) {
			origins.current.set(id, pressed.current);
		}
		setSelected((s) => [...s, id]);
	};
	const empty =
		stake.data && stake.data.items.length === 0 && chosen.length === 0;

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle>{t("Create a bundle")}</DialogTitle>
					<DialogDescription>
						{t(
							"Sell items from your inventory together for one price. Buyers see every item before they pay. The items leave your inventory until the bundle is sold or withdrawn."
						)}
					</DialogDescription>
				</DialogHeader>
				{empty ? (
					<div className="rounded-md bg-tint p-6 text-center text-sm">
						<p className="font-medium">{t("No items in your inventory.")}</p>
						<p className="mt-1 text-muted-foreground">
							{t("Bundles are made from items in your inventory.")}
						</p>
					</div>
				) : (
					<form
						className="grid gap-4 md:grid-cols-2"
						onSubmit={(e) => {
							e.preventDefault();
							create.mutate({ itemIds: chosen, message, name, price });
						}}
					>
						<div className="space-y-3">
							<div className="space-y-1">
								<Label htmlFor="box-name">{t("Name")}</Label>
								<Input
									id="box-name"
									maxLength={MYSTERYBOX_NAME_MAX}
									onChange={(e) => setName(e.target.value)}
									placeholder={t("Winter Hats")}
									value={name}
								/>
							</div>
							<div className="space-y-1">
								<Label htmlFor="box-message">{t("Message")}</Label>
								<Textarea
									id="box-message"
									maxLength={MYSTERYBOX_MESSAGE_MAX}
									onChange={(e) => setMessage(e.target.value)}
									placeholder={t("Anything buyers should know…")}
									rows={3}
									value={message}
								/>
							</div>
							<div className="space-y-1">
								<Label htmlFor="box-price">{t("Price ($)")}</Label>
								<Input
									id="box-price"
									inputMode="decimal"
									min="0.01"
									onChange={(e) => setPrice(e.target.value)}
									placeholder="99.99"
									step="0.01"
									type="number"
									value={price}
								/>
							</div>
							<PackingBox
								entries={packed}
								max={MAX_ITEMS}
								onRemove={(id) => setSelected((s) => s.filter((x) => x !== id))}
								origins={origins}
								sealed={sealed}
							/>
						</div>
						{/* biome-ignore lint/a11y/noStaticElementInteractions: only stops Enter in the search from sending the form */}
						{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: same */}
						<div
							onKeyDown={(e) => {
								if (isSubmitEnter(e) && e.target instanceof HTMLInputElement) {
									e.preventDefault();
								}
							}}
							ref={picker}
						>
							<ItemPicker
								className="h-[min(50dvh,26rem)] max-md:h-[18rem]"
								error={stake.error}
								items={items}
								loading={stake.isPending}
								meta={shopPrice}
								onRetry={() => stake.refetch()}
								onToggle={(item) => toggle(item.id)}
								picked={chosen}
								toolbar={
									chosen.length >= MAX_ITEMS ? (
										<p className="text-muted-foreground text-xs" role="status">
											{t(
												"A bundle holds at most {max} items. Take one out to add another.",
												{ max: MAX_ITEMS }
											)}
										</p>
									) : null
								}
							/>
						</div>
						<DialogFooter className="md:col-span-2">
							<Button
								busy={create.isPending}
								disabled={
									sealed ||
									!name.trim() ||
									!(Number(price) > 0) ||
									chosen.length === 0
								}
								type="submit"
							>
								{sealed ? t("Sealed") : null}
								{!sealed && create.isPending ? t("Creating…") : null}
								{sealed || create.isPending ? null : t("Create bundle")}
							</Button>
						</DialogFooter>
					</form>
				)}
			</DialogContent>
		</Dialog>
	);
}
