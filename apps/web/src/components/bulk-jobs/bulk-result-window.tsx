"use client";

import {
	BULK_DROPS_PAGE,
	type BulkDetail,
	type BulkDrop,
	type BulkJob,
	type BulkJobView,
	type BulkKind,
} from "@hype/contracts/bulk-jobs";
import { plainText, shownName } from "@hype/contracts/colour-codes";
import type { CraftBatchItem } from "@hype/contracts/inventory";
import type { PageResult } from "@hype/contracts/pagination";
import { shownCopyName } from "@hype/contracts/shiny";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	type UseQueryResult,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { playRewardText } from "@/components/arcade/play-reward";
import { LotteryBatchSummary } from "@/components/casino/lottery-batch-result";
import { SafeBatchSummary } from "@/components/casino/safe-batch-result";
import { rewardsLine } from "@/components/contracts-hub/hub-words";
import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import {
	ItemGrid,
	ItemGridSkeleton,
	ItemTile,
} from "@/components/items/item-tile";
import { UnusualPill } from "@/components/items/unusual-pill";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { InfiniteEnd, uniqueItems } from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { qualityTextColor } from "@/lib/name-color";
import { isRunning, sumRewards } from "./bulk-model";
import { bulkTitle, kindNote, levelLine, missedLines } from "./bulk-words";
import { bulkDropsKey, bulkJobKey, useMarkSeen } from "./use-bulk-jobs";

/* The hatching and a pet's own window load with the first eggs (#1997). */
const EggsResult = dynamic(
	() => import("@/components/pets/eggs-result").then((m) => m.EggsResult),
	{ loading: () => <ItemGridSkeleton count={6} />, ssr: false }
);
const InspectDialog = dynamic(
	() =>
		import("@/components/inventory/inspect-dialog").then(
			(m) => m.InspectDialog
		),
	{ ssr: false }
);

/** Kinds that give items; the others are told by their `detail`. */
const WITH_DROPS: ReadonlySet<BulkKind> = new Set([
	"cards",
	"chests",
	"collection",
	"contracts",
	"eggs",
	"takeout",
]);
/** Kinds that give nothing, but say what did not go through (#4585). */
const WITH_LINES: ReadonlySet<BulkKind> = new Set(["feed", "sell"]);

const tileItem = ({ item, level, paint, pet, shiny, unusual }: BulkDrop) => ({
	...item,
	level,
	paint,
	pet,
	shiny,
	unusual,
});

/** The best item of the whole job, in front of the rest. */
function BestDrop({ drop }: { drop: BulkDrop }) {
	return (
		<div className="flex items-center gap-3">
			<ItemTile item={tileItem(drop)} size="lg" />
			<div className="min-w-0 space-y-1">
				<p className="text-muted-foreground text-xs">Best of them all</p>
				<p
					className="font-medium"
					style={{ color: qualityTextColor(drop.item.quality) }}
				>
					<ColouredText text={shownCopyName(tileItem(drop))} />
				</p>
				{drop.unusual ? <UnusualPill unusual={drop.unusual} /> : null}
			</div>
		</div>
	);
}

/** Everything the job gave, best first; more loads as the list is scrolled. */
function Drops({
	id,
	onInspect,
}: {
	id: string;
	/** Opens the window of a copy the player can look at. */
	onInspect?: (copyId: string) => void;
}) {
	const drops = useInfiniteQuery({
		getNextPageParam: (last: PageResult<BulkDrop>) =>
			last.page < last.pages ? last.page + 1 : undefined,
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<PageResult<BulkDrop>>(`/api/bulk-jobs/${id}/drops`, {
				limit: BULK_DROPS_PAGE,
				page: pageParam,
			}),
		queryKey: bulkDropsKey(id),
	});
	if (drops.isPending) {
		return <ItemGridSkeleton count={12} />;
	}
	if (!drops.data) {
		return (
			<QueryError
				error={drops.error}
				onRetry={() => drops.refetch()}
				title="Couldn't load the items"
			/>
		);
	}
	const items = uniqueItems(drops.data.pages, (drop) => drop.key);
	if (items.length === 0) {
		return null;
	}
	return (
		<div className="shrink-0 md:max-h-[38vh] md:overflow-y-auto">
			<ItemGrid>
				{items.map(({ copyId, ...drop }) => (
					<ItemTile
						copyId={copyId}
						count={drop.count > 1 ? drop.count : undefined}
						item={tileItem(drop)}
						key={drop.key}
						note={drop.bonus ? "Came on top of a normal item" : undefined}
						onClick={copyId && onInspect ? () => onInspect(copyId) : undefined}
					/>
				))}
			</ItemGrid>
			<InfiniteEnd inPanel query={drops} />
		</div>
	);
}

function UsedCards({ used }: { used: CraftBatchItem[] }) {
	return (
		<div className="space-y-1">
			<p className="font-medium text-xs">Used</p>
			<ul
				aria-label="Cards used"
				className="flex max-h-24 flex-wrap gap-1 overflow-y-auto"
			>
				{used.map((u) => (
					<li
						className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground text-xs tabular-nums"
						key={u.item.itemId}
					>
						{plainText(u.item.name)} ×{u.quantity}
					</li>
				))}
			</ul>
		</div>
	);
}

/** The XP of an Auto slot (#1772) and each copy it left alone, with why. */
function SlottedDetail({
	skipped,
	xp,
}: Extract<BulkDetail, { kind: "collection" }>) {
	return (
		<>
			{xp > 0 ? (
				<p className="text-sm">
					You got <CurrencyAmount amount={xp} currency="xp" />.
				</p>
			) : null}
			{skipped.length > 0 ? (
				<div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
					<p className="font-medium">
						Not slotted, nothing else was used instead
					</p>
					<ul
						aria-label="Not slotted"
						className="space-y-2 md:max-h-[24vh] md:overflow-y-auto"
					>
						{skipped.map(({ item, reason }) => (
							<li className="flex items-center gap-2" key={item.itemId}>
								<ItemTile item={item} size={32} />
								<span className="min-w-0">
									<span
										className="font-medium"
										style={{ color: qualityTextColor(item.quality) }}
									>
										<ColouredText text={shownName(item)} />
									</span>{" "}
									<span className="text-muted-foreground">{reason}</span>
								</span>
							</li>
						))}
					</ul>
				</div>
			) : null}
		</>
	);
}

/** What claimed contracts paid, and each one that was closed without pay. */
function ClaimedDetail({
	rewards,
	unpaid = [],
}: Extract<BulkDetail, { kind: "contracts" }>) {
	return (
		<>
			{unpaid.length > 0 ? (
				<ul
					aria-label="Closed without pay"
					className="space-y-1 rounded-lg bg-muted p-3 text-sm"
				>
					{unpaid.map((line) => (
						<li key={line}>{line}</li>
					))}
				</ul>
			) : null}
			{rewards.length > 0 ? (
				<p className="text-sm">
					You received{" "}
					<CurrencyText>{rewardsLine(sumRewards(rewards))}</CurrencyText>.
				</p>
			) : null}
		</>
	);
}

/** What the items do not say, drawn by each page's own summary. */
function Detail({ detail }: { detail: BulkDetail }) {
	switch (detail.kind) {
		case "cards":
			return detail.used.length > 0 ? <UsedCards used={detail.used} /> : null;
		case "collection":
			return <SlottedDetail {...detail} />;
		case "contracts":
			return <ClaimedDetail {...detail} />;
		case "lottery":
			return <LotteryBatchSummary result={detail.result} />;
		case "safe":
			return <SafeBatchSummary result={detail.result} />;
		default:
			return null;
	}
}

/** What did not go through and why, then the XP and level-ups. */
function Lines({ job }: { job: BulkJob }) {
	const missed = missedLines(job);
	const paid = [
		job.play ? playRewardText(job.play) : null,
		levelLine(job.play),
	].filter(Boolean);
	return (
		<>
			{missed.length > 0 ? (
				<ul
					aria-label="What did not go through"
					className="space-y-1 rounded-lg bg-muted p-3 text-sm"
				>
					{missed.map((line) => (
						<li key={line}>{line}</li>
					))}
				</ul>
			) : null}
			{paid.length > 0 ? (
				<p className="text-sm">
					<CurrencyText>{paid.join(" ")}</CurrencyText>
				</p>
			) : null}
		</>
	);
}

function Result({ view: { detail, job } }: { view: BulkJobView }) {
	const drops = WITH_DROPS.has(job.kind);
	return (
		<>
			{/* A summary of the page's own says what was left out itself. */}
			{drops || WITH_LINES.has(job.kind) ? <Lines job={job} /> : null}
			{job.best ? <BestDrop drop={job.best} /> : null}
			{detail ? <Detail detail={detail} /> : null}
			{drops ? <Drops id={job.id} /> : null}
		</>
	);
}

/** The title, the result and Done; every kind but eggs. */
function PlainResult({
	onClose,
	view,
}: {
	onClose: () => void;
	view: UseQueryResult<BulkJobView>;
}) {
	const job = view.data?.job;
	return (
		<>
			<DialogHeader>
				<DialogTitle>{job ? bulkTitle(job) : "Your result"}</DialogTitle>
				<DialogDescription>
					{job ? kindNote(job) : "One moment."}
				</DialogDescription>
			</DialogHeader>
			{view.isPending ? <ItemGridSkeleton count={12} /> : null}
			{view.error && !view.data ? (
				<QueryError
					error={view.error}
					onRetry={() => view.refetch()}
					title="Couldn't load the result"
				/>
			) : null}
			{view.data ? <Result view={view.data} /> : null}
			<DialogFooter>
				<Button onClick={onClose}>Done</Button>
			</DialogFooter>
		</>
	);
}

/**
 * The result of one bulk job (#1721), over whatever page the player is on;
 * a drawer on a phone, like every dialog. Once it is on the screen the job
 * counts as seen and leaves the toast; eggs hatch first (#1997).
 */
export function BulkResultWindow({
	id,
	onClose,
	open,
}: {
	id: string;
	onClose: () => void;
	open: boolean;
}) {
	const view = useQuery({
		enabled: open,
		queryFn: () => api.get<BulkJobView>(`/api/bulk-jobs/${id}`),
		queryKey: bulkJobKey(id),
	});
	const markSeen = useMarkSeen();
	/** The pet whose own window is open over this one. */
	const [inspecting, setInspecting] = useState<string | null>(null);
	const job = view.data?.job;
	const hatched = job?.kind === "eggs" && !isRunning(job) ? job : null;
	const unseen =
		open && job !== undefined && !(hatched || isRunning(job) || job.seen);
	useEffect(() => {
		if (unseen) {
			markSeen(id);
		}
	}, [id, markSeen, unseen]);

	return (
		<Dialog onOpenChange={(next) => (next ? null : onClose())} open={open}>
			<DialogContent
				className={hatched?.total === 1 ? "sm:max-w-lg" : "sm:max-w-2xl"}
			>
				{hatched ? (
					<EggsResult
						job={hatched}
						lines={<Lines job={hatched} />}
						onClose={onClose}
						onInspect={setInspecting}
					>
						<Drops id={id} onInspect={setInspecting} />
					</EggsResult>
				) : (
					<PlainResult onClose={onClose} view={view} />
				)}
			</DialogContent>
			{hatched ? (
				<InspectDialog
					id={inspecting}
					onOpenChange={() => setInspecting(null)}
				/>
			) : null}
		</Dialog>
	);
}
