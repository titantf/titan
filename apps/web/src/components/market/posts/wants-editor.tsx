"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import {
	TRADE_POST_CATALOG_SHOWN,
	TRADE_POST_MAX_WANTS,
} from "@hype/contracts/trade-post-limits";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { SearchIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { ItemTile } from "@/components/items/item-tile";
import { CatalogPickerDialog } from "@/components/items/picker/catalog-pick";
import type { PickerItem } from "@/components/items/picker/item-picker";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { wholeAmount } from "@/lib/amount";
import { api } from "@/lib/api-client";

import { marketPickerItem } from "../market-picker";
import type { MarketItem } from "../types";
import { type PostDraft, wantCount } from "./post-draft";
import { POSTS_KEY, type TradePostCatalog } from "./types";

const FULL_HINT = `A post can want at most ${TRADE_POST_MAX_WANTS} things. Remove one to add another.`;

async function searchCatalog(search: string) {
	const res = await api.get<TradePostCatalog>("/api/market/posts/catalog", {
		search,
	});
	return res.items;
}

/** A labelled amount field (credits in dollars, gems as a whole number). */
export function AmountField({
	id,
	label,
	value,
	onChange,
	hint,
	gems = false,
	invalid,
	error,
}: {
	id: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	hint?: ReactNode;
	gems?: boolean;
	invalid?: { "aria-describedby"?: string; "aria-invalid"?: true };
	error?: ReactNode;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>
				<CurrencyIcon
					className="size-3.5"
					currency={gems ? "gems" : "credits"}
				/>
				{label}
			</Label>
			<Input
				autoComplete="off"
				className="w-full tabular-nums sm:w-40"
				id={id}
				inputMode={gems ? "numeric" : "decimal"}
				onChange={(e) =>
					onChange(gems ? wholeAmount(e.target.value) : e.target.value)
				}
				placeholder={gems ? "0" : "0.00"}
				value={value}
				{...invalid}
			/>
			{error}
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

/**
 * The Wants side: specific items from the catalogue, an amount of credits,
 * an amount of gems, and "Open to offers". At most 16 things in total.
 */
export function WantsEditor({
	draft,
	onChange,
	searchId,
	fieldIds,
	errors,
	invalid,
}: {
	draft: PostDraft;
	onChange: (patch: Partial<PostDraft>) => void;
	/** Id of the item search: the form's "want something" error points at it. */
	searchId: string;
	fieldIds: { credits: string; gems: string; offers: string };
	errors: { credits?: ReactNode; gems?: ReactNode; wants?: ReactNode };
	invalid: (id: string) => {
		"aria-describedby"?: string;
		"aria-invalid"?: true;
	};
}) {
	const count = wantCount(draft);
	const full = count >= TRADE_POST_MAX_WANTS;
	const chosen = new Set(draft.wantItems.map((item) => item.id));
	const [picking, setPicking] = useState(false);
	const toItem = (item: MarketItem): PickerItem => ({
		...marketPickerItem(item.id, item),
		blocked: full && !chosen.has(item.id) ? FULL_HINT : null,
	});
	const toggle = (item: MarketItem) =>
		onChange({
			wantItems: chosen.has(item.id)
				? draft.wantItems.filter((x) => x.id !== item.id)
				: [...draft.wantItems, item],
		});
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<p className="text-muted-foreground text-sm">
					Say what you would take for it. You can list several things.
				</p>
				<p className="text-muted-foreground text-sm tabular-nums">
					{count} of {TRADE_POST_MAX_WANTS}
				</p>
			</div>
			{draft.wantItems.length > 0 ? (
				<ul aria-label="Wanted items" className="space-y-1">
					{draft.wantItems.map((item) => (
						<li
							className="flex items-center gap-2 rounded-lg bg-tint p-1.5"
							key={item.id}
						>
							<ItemTile item={item} size={36} />
							<span className="min-w-0 flex-1 truncate text-sm">
								<ColouredText text={shownName(item)} />
								<span className="text-muted-foreground"> {item.quality}</span>
							</span>
							<Button
								aria-label={`Remove ${item.quality} ${plainText(item.name)}`}
								onClick={() =>
									onChange({
										wantItems: draft.wantItems.filter((x) => x.id !== item.id),
									})
								}
								size="icon-sm"
								type="button"
								variant="ghost"
							>
								<XIcon />
							</Button>
						</li>
					))}
				</ul>
			) : null}
			<div className="space-y-1.5">
				<Button
					id={searchId}
					onClick={() => setPicking(true)}
					type="button"
					variant="secondary"
				>
					<SearchIcon aria-hidden="true" />
					{draft.wantItems.length > 0
						? "Change wanted items"
						: "Pick wanted items"}
				</Button>
				<p className="text-muted-foreground text-xs">
					{full
						? FULL_HINT
						: "Search the catalogue by name, with filters and sort."}
				</p>
			</div>
			<CatalogPickerDialog
				description="Tap an item to add it, tap it again to drop it."
				footer={`${count} of ${TRADE_POST_MAX_WANTS}`}
				minSearch={2}
				mostFound={TRADE_POST_CATALOG_SHOWN}
				onOpenChange={setPicking}
				onToggle={toggle}
				open={picking}
				picked={draft.wantItems.map((item) => item.id)}
				pickedItems={draft.wantItems}
				queryKey={(q) => [...POSTS_KEY, "catalog", q]}
				search={searchCatalog}
				title="Items you want"
				toItem={toItem}
			/>
			{errors.wants}
			<div className="flex flex-wrap gap-4">
				<AmountField
					error={errors.credits}
					id={fieldIds.credits}
					invalid={invalid(fieldIds.credits)}
					label="Credits you want ($)"
					onChange={(wantCredits) => onChange({ wantCredits })}
					value={draft.wantCredits}
				/>
				<AmountField
					error={errors.gems}
					gems
					id={fieldIds.gems}
					invalid={invalid(fieldIds.gems)}
					label="Gems you want"
					onChange={(wantGems) => onChange({ wantGems })}
					value={draft.wantGems}
				/>
			</div>
			<div className="flex items-start gap-3 rounded-lg bg-tint p-3">
				<Switch
					checked={draft.wantOffers}
					id={fieldIds.offers}
					onCheckedChange={(wantOffers) => onChange({ wantOffers })}
				/>
				<div className="space-y-0.5">
					<Label htmlFor={fieldIds.offers}>Open to offers</Label>
					<p className="text-muted-foreground text-xs">
						Shows "Open to offers" on the post: you will look at anything, not
						only what is listed above.
					</p>
				</div>
			</div>
		</div>
	);
}
