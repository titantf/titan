"use client";

// One of TF2's own effects, taunts or stances (#1888) in place of a picker's
// content, in the same window: on the live 3D figure, with its price and the
// button that buys it. They have no shop item of their own to open, so this is
// where they are bought. A chunk of its own, opened by useItemView.
import { isPoseKind } from "@hype/contracts/poses";
import { Button } from "@hype/ui/components/button";
import {
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ArrowLeftIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { useMyWardrobe } from "@/components/commerce/use-site-shop";
import { PoseTryOn } from "@/components/items/preview/pose-try-on";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";

import { wardrobeDto } from "./look-list";
import { useUnlockWardrobe } from "./use-unlock-wardrobe";
import { useWardrobeCatalog } from "./use-wardrobe-catalog";
import { useWearWardrobe } from "./use-wear-wardrobe";
import { Wardrobe3D } from "./wardrobe-3d";
import { UnlockAction } from "./wardrobe-dialog";
import { WardrobeFigure } from "./wardrobe-figure";
import { KindChip, Price, Progress } from "./wardrobe-parts";

/** In place of the item: being read, or a Retry when that failed (#6749). */
function NoItem({
	catalog: { data, error, refetch },
}: {
	catalog: ReturnType<typeof useWardrobeCatalog>;
}) {
	return data || error ? (
		<QueryError
			className="bg-tint"
			error={error}
			onRetry={() => refetch()}
			title="Couldn't load this item"
		/>
	) : (
		<Skeleton className="h-64 w-full rounded-xl" />
	);
}

export function LookView({ id, onBack }: { id: string; onBack: () => void }) {
	const back = useRef<HTMLButtonElement>(null);
	const catalog = useWardrobeCatalog();
	const listed = catalog.data?.items.find((one) => one.id === id);
	const { data: me } = useMe();
	const mine = useMyWardrobe();
	const unlock = useUnlockWardrobe();
	const wear = useWearWardrobe();
	useEffect(() => {
		// The button that opened this is hidden now: start at the top, on Back.
		back.current?.focus({ preventScroll: true });
		back.current?.closest('[data-slot="dialog-content"]')?.scrollTo(0, 0);
	}, []);

	const item = listed ? wardrobeDto(listed) : null;
	const balance = me ? me.balances.credits : null;
	const owned = mine.data?.owned ?? [];
	return (
		<>
			{/* On a phone the drawer pins a "-header" on top (drawer-phone.css). */}
			<div
				className="flex items-center gap-2 sm:pr-8"
				data-item-view=""
				data-slot="item-view-header"
			>
				<Button onClick={onBack} ref={back} size="sm" variant="ghost">
					<ArrowLeftIcon />
					Back
				</Button>
			</div>
			{item ? (
				<div className="grid gap-5 md:grid-cols-[1.1fr_1fr]" data-item-view="">
					<div className="relative aspect-[16/10] overflow-hidden rounded-xl md:aspect-square">
						<Wardrobe3D
							item={item}
							picture={<WardrobeFigure item={item} play={false} />}
						/>
						<span className="pointer-events-none absolute top-3 left-3">
							<KindChip kind={item.kind} />
						</span>
					</div>
					<div className="flex flex-col gap-4">
						<DialogHeader className="text-left">
							<DialogTitle className="font-display font-extrabold text-2xl uppercase leading-none">
								{item.name}
							</DialogTitle>
							<DialogDescription>{item.blurb}</DialogDescription>
						</DialogHeader>
						<Price item={item} />
						<Progress
							balance={balance}
							item={item}
							owned={owned.includes(id)}
						/>
					</div>
					{isPoseKind(item.kind) ? (
						<div className="md:col-span-2">
							<PoseTryOn id={id} kind={item.kind} />
						</div>
					) : null}
				</div>
			) : (
				<div data-item-view="">
					<NoItem catalog={catalog} />
				</div>
			)}
			{item ? (
				<div
					className="max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-4 max-md:bg-popover max-md:px-4 max-md:pt-2 max-md:pb-4"
					data-drawer-footer=""
					data-item-view=""
				>
					<UnlockAction
						item={item}
						onUnlock={() => unlock.mutate(item, { onSuccess: onBack })}
						onWear={(on) =>
							wear.mutate({ itemId: on ? id : null, kind: item.kind })
						}
						pending={unlock.isPending || (balance !== null && mine.isPending)}
						viewer={balance === null ? null : { balance, owned }}
						worn={mine.data?.equipped[item.kind] === id}
					/>
				</div>
			) : null}
		</>
	);
}
