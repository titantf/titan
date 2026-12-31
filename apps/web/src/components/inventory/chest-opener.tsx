"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { PackageOpenIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type FormEvent, useState } from "react";
import { WinningsNote } from "@/components/arcade/winnings-note";
import { Num } from "@/components/core/num";
import { SettingChoice } from "@/components/core/setting-choice";
import {
	ItemGrid,
	ItemGridSkeleton,
	ItemTile,
} from "@/components/items/item-tile";
import {
	firstLoadError,
	QueryError,
	QueryState,
} from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { CapsuleBadge } from "./capsule-countdown";
import { ChestKindsBar } from "./chest-contents";
import { ChestKinds } from "./chest-kinds";
import { useChestList } from "./use-chest-list";
import { useChestOpening } from "./use-chest-opening";
import { firstToOpen, nextOfKind } from "./use-kind-opening";

/* Eggs hatch as chests open (#1997); they load after the chests. */
const EggKinds = dynamic(
	() => import("@/components/pets/egg-kinds").then((m) => m.EggKinds),
	{ ssr: false }
);

/**
 * chests.php + load_chests.php + use_chest.php, with the rolling reel: the
 * inventory's Chests view (#1335, was /arcade/chests). Open N of one kind
 * (#1077) or N of any kind; a chest's own window opens that one.
 */
export function ChestOpener({
	onInspect,
}: {
	/** A click on a chest: the item's inspect window. */
	onInspect: (id: string) => void;
}) {
	const t = useT();
	const [amount, setAmount] = useState("");
	/** What "Open another" stays with (#4678); none after "Unbox N" of any kind. */
	const [openedKind, setOpenedKind] = useState<string>();
	const { items, kinds, query: chests, total } = useChestList();
	// Without the sealed Time Capsules (#935), which `kinds` leaves out.
	const ready = kinds.reduce((sum, kind) => sum + kind.count, 0);
	const moreFailed = chests.isFetchNextPageError && !chests.isFetchingNextPage;
	const { busy, layer, open } = useChestOpening({
		next: (opened) => nextOfKind(openedKind, { items, kinds }, opened),
		onOpened: () => setAmount(""),
	});

	/** Opens `count` chests, of one kind when `itemId` names it. */
	function openMany(count: number, itemId?: string) {
		setOpenedKind(itemId);
		open({
			pick: { count, itemId },
			reelChestId: firstToOpen(items, itemId)?.id,
		});
	}

	function unbox(event: FormEvent) {
		event.preventDefault();
		const n = Number(amount);
		if (!Number.isInteger(n) || n <= 0) {
			toast.error(t("Enter a whole number greater than 0."));
			return;
		}
		if (n > ready) {
			toast.error(
				t("You only have {count} chests to open.", {
					count: formatNumber(ready),
				})
			);
			return;
		}
		openMany(n);
	}

	return (
		<div className="space-y-4">
			<WinningsNote />
			{/* One kind: its own row below already opens any number of it. */}
			{kinds.length > 1 ? (
				<form className="flex flex-wrap items-center gap-2" onSubmit={unbox}>
					<Input
						aria-label={t("Number of chests to unbox")}
						className="w-28"
						inputMode="numeric"
						onChange={(e) => setAmount(e.target.value)}
						placeholder={t("Amount")}
						value={amount}
					/>
					<Button busy={busy} disabled={ready === 0} type="submit">
						<PackageOpenIcon />
						{t("Unbox")}
					</Button>
					<Button
						disabled={ready === 0}
						onClick={() => setAmount(String(ready))}
						type="button"
						variant="outline"
					>
						{t("Select all")}
					</Button>
					<Badge className="ml-auto" variant="outline">
						<Num value={total} /> chests
					</Badge>
				</form>
			) : null}

			<ChestKinds
				busy={busy}
				kinds={kinds}
				onOpen={({ itemId }, count) => openMany(count, itemId)}
			/>

			<div className="rounded-xl bg-card px-4">
				<SettingChoice name="autoOpenChests" />
			</div>

			<EggKinds />

			<ChestKindsBar kinds={kinds} />

			<QueryState
				empty={
					<Empty className="rounded-xl bg-card">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<PackageOpenIcon />
							</EmptyMedia>
							<EmptyTitle>{t("You do not have any chests.")}</EmptyTitle>
							<EmptyDescription>
								{t("Chests drop in-game, from supply drops and events.")}
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={firstLoadError(chests)}
				errorTitle={t("Couldn't load your chests")}
				isEmpty={items.length === 0}
				loading={chests.isPending}
				onRetry={() => chests.refetch()}
				skeleton={<ItemGridSkeleton />}
			>
				<ItemGrid>
					{items.map((chest) => (
						<ItemTile
							badge={<CapsuleBadge opensAt={chest.opensAt} />}
							disabled={busy}
							favourite={chest.favourite}
							item={chest}
							key={chest.id}
							onClick={() => onInspect(chest.id)}
						/>
					))}
				</ItemGrid>
			</QueryState>

			{moreFailed ? (
				<QueryError
					error={chests.error}
					onRetry={() => chests.fetchNextPage()}
					title="Couldn't load more chests"
				/>
			) : null}
			{chests.hasNextPage && !moreFailed ? (
				<div className="flex flex-col items-center gap-2">
					<p className="text-muted-foreground text-sm">
						Showing <Num value={items.length} /> of <Num value={total} />{" "}
						chests. Unbox counts every chest you can open now.
					</p>
					<Button
						disabled={chests.isFetchingNextPage}
						onClick={() => chests.fetchNextPage()}
						type="button"
						variant="outline"
					>
						{t("Show more")}
					</Button>
				</div>
			) : null}

			{layer}
		</div>
	);
}
