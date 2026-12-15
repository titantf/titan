"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { PageResult } from "@hype/contracts/pagination";
import { SANTA_LIKES_MAX, type SantaLike } from "@hype/contracts/secret-santa";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useId, useState } from "react";
import { SHOP_CATEGORIES } from "@/components/commerce/shop-filters";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";

interface ShopItem {
	id: string;
	image: string;
	name: string;
	quality: string;
}

/** Kinds worth wishing for (the shop's categories, without the catch-alls). */
const KINDS = SHOP_CATEGORIES.filter(
	(c) => !["Any", "Miscellaneous", "Trash", "Battle Pass"].includes(c)
);

const sameLike = (a: SantaLike, b: SantaLike) =>
	a.kind === b.kind && a.value === b.value;

/** A like shown on a tag: a kind of item, or one item with its art. */
export function LikeChip({
	like,
	onRemove,
}: {
	like: SantaLike;
	onRemove?: () => void;
}) {
	return (
		<span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-tint py-1 pr-2.5 pl-1.5 font-medium text-sm">
			{like.kind === "item" ? (
				<span
					className="item-frame flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full"
					{...itemFrame(like.quality)}
				>
					<ItemImg
						alt=""
						image={like.image}
						preview={{
							image: like.image,
							itemId: like.value,
							name: like.label,
							quality: like.quality,
						}}
						quality={like.quality}
						size={24}
					/>
				</span>
			) : (
				<span
					aria-hidden="true"
					className="ml-1 size-2 shrink-0 rounded-full bg-brand"
				/>
			)}
			<span className="truncate">{like.label}</span>
			{onRemove ? (
				<button
					aria-label={`Remove ${like.label}`}
					className="-mr-1 rounded-full p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
					onClick={onRemove}
					type="button"
				>
					<XIcon aria-hidden="true" className="size-3.5" />
				</button>
			) : null}
		</span>
	);
}

/**
 * Pick up to five things you like: kinds of items (the shop's categories) or
 * single items found by name. Your Santa sees them next to your wish note.
 */
export function LikesPicker({
	value,
	onChange,
}: {
	value: SantaLike[];
	onChange: (next: SantaLike[]) => void;
}) {
	const id = useId();
	const [search, setSearch] = useState("");
	const term = useDebouncedValue(search.trim(), 300);
	const full = value.length >= SANTA_LIKES_MAX;
	const results = useQuery({
		enabled: term.length >= 2,
		queryFn: () =>
			api.get<PageResult<ShopItem>>("/api/commerce/shop/items", {
				limit: 8,
				search: term,
			}),
		queryKey: ["secret-santa", "like-search", term],
	});
	const toggle = (like: SantaLike) => {
		if (value.some((v) => sameLike(v, like))) {
			onChange(value.filter((v) => !sameLike(v, like)));
		} else if (!full) {
			onChange([...value, like]);
		}
	};
	const found = results.data?.items ?? [];
	return (
		<div className="space-y-3">
			<div className="flex items-baseline justify-between gap-3">
				<p className="font-semibold text-sm" id={`${id}-label`}>
					What you like
				</p>
				<p className="text-muted-foreground text-xs tabular-nums">
					{value.length} of {SANTA_LIKES_MAX} picked
				</p>
			</div>
			{value.length > 0 ? (
				<ul aria-label="Picked" className="flex flex-wrap gap-1.5">
					{value.map((like) => (
						<li className="min-w-0" key={`${like.kind}:${like.value}`}>
							<LikeChip like={like} onRemove={() => toggle(like)} />
						</li>
					))}
				</ul>
			) : null}
			<fieldset
				aria-labelledby={`${id}-label`}
				className="flex flex-wrap gap-1.5"
			>
				{KINDS.map((kind) => {
					const like: SantaLike = {
						image: null,
						kind: "category",
						label: kind,
						quality: null,
						value: kind,
					};
					const on = value.some((v) => sameLike(v, like));
					return (
						<button
							aria-pressed={on}
							className={cn(
								"rounded-full px-3 py-1.5 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
								on
									? "bg-brand text-brand-foreground"
									: "bg-tint hover:bg-tint-strong",
								full && !on && "cursor-not-allowed opacity-50"
							)}
							disabled={full && !on}
							key={kind}
							onClick={() => toggle(like)}
							type="button"
						>
							{kind}
						</button>
					);
				})}
			</fieldset>
			<div className="space-y-1.5">
				<Label htmlFor={`${id}-search`}>Or one item in particular</Label>
				<Input
					autoComplete="off"
					disabled={full}
					id={`${id}-search`}
					onChange={(e) => setSearch(e.target.value)}
					placeholder="Search the shop by name"
					value={search}
				/>
				{term.length >= 2 && results.isSuccess && found.length === 0 ? (
					<p className="text-muted-foreground text-sm" role="status">
						Nothing in the shop matches that name.
					</p>
				) : null}
				{results.isError ? (
					<p className="text-destructive text-sm" role="status">
						The search did not load. Try again in a moment.
					</p>
				) : null}
				{found.length > 0 ? (
					<ul aria-label="Search results" className="grid gap-1 sm:grid-cols-2">
						{found.map((item) => {
							const like: SantaLike = {
								image: item.image,
								kind: "item",
								label: `${item.quality} ${plainText(item.name)}`,
								quality: item.quality,
								value: item.id,
							};
							const on = value.some((v) => sameLike(v, like));
							return (
								<li key={item.id}>
									<button
										aria-pressed={on}
										className={cn(
											"flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
											on ? "bg-brand/15" : "bg-tint hover:bg-tint-strong"
										)}
										disabled={full && !on}
										onClick={() => toggle(like)}
										type="button"
									>
										<span
											className="item-frame flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg"
											{...itemFrame(item.quality)}
										>
											<ItemImg
												alt=""
												image={item.image}
												preview={fromBasic(item)}
												quality={item.quality}
												size={36}
											/>
										</span>
										<span className="min-w-0 flex-1 truncate">
											{item.quality} <ColouredText text={item.name} />
										</span>
										<span className="shrink-0 font-semibold text-muted-foreground text-xs">
											{on ? "Picked" : "Pick"}
										</span>
									</button>
								</li>
							);
						})}
					</ul>
				) : null}
			</div>
		</div>
	);
}
