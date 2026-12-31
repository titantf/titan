"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { HelpCircleIcon, PackageIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { docsUrl } from "@/components/core/docs-link";
import { useInvalidateInventory } from "@/components/inventory/hooks";
import { QueryState, SkeletonList } from "@/components/site/query-state";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { BundleBought } from "./bundle-bought";
import { BundleCard } from "./bundle-card";
import {
	BUNDLE_PLACE,
	BundleDialog,
	type BundlePurchase,
} from "./bundle-dialog";
import type {
	BuyMysteryboxResult,
	CursorPage,
	Mysterybox,
	MysteryboxDetail,
} from "./types";
import { LoadMore, useCursorList } from "./use-cursor-list";
import { MARKET_KEY, useMarketAction } from "./use-market-action";

const PATH = "/api/market/mysteryboxes";

/**
 * The Bundles tab: bundles for sale, newest first, with every item in view.
 * (They were mystery boxes; the API and the code keep that name.)
 */
export function MysteryboxGrid({
	initial,
}: {
	/** First page from the server; without it the grid loads itself. */
	initial?: CursorPage<Mysterybox>;
}) {
	const t = useT();
	const { data: me } = useMe();
	const [open, setOpen] = useState<Mysterybox | null>(null);
	const [bought, setBought] = useState<BuyMysteryboxResult | null>(null);
	const invalidateInventory = useInvalidateInventory();
	const { items: boxes, query } = useCursorList<Mysterybox>({
		initial,
		path: PATH,
		queryKey: [...MARKET_KEY, "mysteryboxes"],
	});
	// Back from getting credits: the same bundle again (#2057). It may be
	// further down than the first page of the list.
	useKeptChoices<{ id: string }>(BUNDLE_PLACE, true, ({ id }) => {
		if (id) {
			api
				.get<MysteryboxDetail>(`${PATH}/${encodeURIComponent(id)}`)
				.then(setOpen)
				.catch(() => toast.error(t("Couldn't open the bundle again")));
		}
	});
	const buy = useMarketAction(
		({ id, wear }: BundlePurchase, attempt) =>
			api.post<BuyMysteryboxResult>(`${PATH}/${id}/buy`, { wear }, attempt),
		{
			onSuccess: (result) => {
				setOpen(null);
				setBought(result);
				invalidateInventory();
			},
		}
	);
	const withdraw = useMarketAction(
		(id: string, attempt) => api.delete(`${PATH}/${id}`, undefined, attempt),
		{
			success: () =>
				t("Bundle withdrawn. Its items are back in your inventory."),
		}
	);
	const show = useMarketAction(
		(id: string, attempt) =>
			api.post<{ id: string }>(
				`${PATH}/${id}/show-contents`,
				undefined,
				attempt
			),
		{ success: () => t("Your bundle is for sale, with its items in view.") }
	);
	const myId = me?.user.id;
	const running = (action: { isPending: boolean; variables?: string }) =>
		action.isPending ? action.variables : undefined;

	return (
		<div className="space-y-3">
			<Link
				className="relative inline-flex items-center gap-1 text-muted-foreground text-xs after:absolute after:-inset-3 hover:text-foreground"
				href={docsUrl("economy/market#bundles") as Route}
			>
				<HelpCircleIcon className="size-3.5" />
				{t("What are bundles?")}
			</Link>
			<QueryState
				empty={
					<Empty className="border border-dashed">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<PackageIcon />
							</EmptyMedia>
							<EmptyTitle>{t("No bundles found.")}</EmptyTitle>
							<EmptyDescription>
								{t("Create one from items in your inventory.")}
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={boxes.length === 0 ? query.error : null}
				errorTitle={t("Couldn't load bundles")}
				isEmpty={boxes.length === 0}
				loading={query.isPending}
				onRetry={() => query.refetch()}
				skeleton={
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
						<SkeletonList className="h-72" count={3} />
					</div>
				}
			>
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{boxes.map((box) => (
						<BundleCard
							box={box}
							busy={[running(withdraw), running(show)].includes(box.id)}
							buying={buy.isPending && buy.variables.id === box.id}
							key={box.id}
							onOpen={() => setOpen(box)}
							onShowContents={() => show.mutate(box.id)}
							onWithdraw={() => withdraw.mutate(box.id)}
							own={myId === box.seller.userId}
							signedIn={Boolean(me)}
						/>
					))}
				</div>
				<LoadMore noun="bundles" query={query} restoreId="bundles" />
			</QueryState>
			<BundleDialog
				box={open}
				buying={buy.isPending}
				credits={
					me && open && myId !== open.seller.userId ? me.balances.credits : null
				}
				onBuy={(purchase) => buy.mutate(purchase)}
				onOpenChange={(next) => {
					if (!next) {
						setOpen(null);
					}
				}}
			/>
			<BundleBought onClose={() => setBought(null)} result={bought} />
		</div>
	);
}
