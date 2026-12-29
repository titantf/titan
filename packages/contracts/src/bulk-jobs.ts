/**
 * Bulk jobs (#1721): one press on "open 7,000 chests" is one saved job that
 * the server carries out, whatever happens to the page. The site shows it in
 * one toast on every page and keeps the result until the player looked at it.
 *
 * Two shapes, one record:
 * - `chests`, `cards` (auto craft), `contracts` (Claim all) and `collection`
 *   (Auto slot, ./collection-auto-slot) are worked off in groups by the
 *   server; what they gave, or slotted, is in the drops list. So are `takeout`
 *   (copies back from the collection book, #1821), `eggs` (pet eggs, #1997),
 *   `feed` (one meal for each chosen pet) and `sell` (each chosen pet on the
 *   Market for its own price, both #4585). Those two give nothing.
 * - `lottery` (auto buy) and `safe` (random tries) are one transaction; the
 *   answer of their own route is kept as the job's `detail`.
 *
 * - Chests and eggs also start by themselves (`auto`), for a player who turned
 *   on `autoOpenChests` or `autoHatchEggs` (#2281).
 * - A kind's own route starts it: `POST /api/inventory/chests/jobs` (answer
 *   `ChestJobStart`), `POST /api/inventory/cards/jobs` (`CardsJobRequest`),
 *   `POST /api/inventory/collection/auto-slot/jobs` (`CollectionJobRequest`),
 *   `POST /api/inventory/collection/take-out/jobs` (`TakeOutJobRequest`) and
 *   `POST /api/progression/hub/contracts/claim-jobs` (`ContractsJobRequest`),
 *   all four `BulkJobStart`; `POST /api/pets/hatch/jobs` (`EggsJobRequest`,
 *   answer `EggsJobStart`); `POST /api/pets/mine/feed-jobs`
 *   (`FeedPetsJobRequest`) and `POST /api/pets/mine/sell-jobs`
 *   (`SellPetsJobRequest`), both `BulkJobStart`. Lottery and safe keep their
 *   routes and answers.
 * - `GET /api/bulk-jobs`: the viewer's running jobs and finished ones they
 *   have not seen, newest first (`BulkJobList`). Live topic `bulk-jobs`.
 * - `GET /api/bulk-jobs/:id`: one job with its `detail` (`BulkJobView`).
 * - `GET /api/bulk-jobs/:id/drops?page=&limit=`: what it gave, best first,
 *   the same items as one row with a count (`PageResult<BulkDrop>`).
 * - `POST /api/bulk-jobs/:id/stop`: ends after the group it is on.
 * - `POST /api/bulk-jobs/:id/seen`: the player looked at the result.
 */
import type { ArcadePlayReward } from "./arcade-play";
import type { LotteryBatchResult, SafeBatchResult } from "./casino";
import type { AutoSlotSkipped } from "./collection-auto-slot";
import type { HubReward } from "./contracts-hub";
import type {
	ChestOpenRequest,
	ChestResult,
	CraftBatchItem,
	ItemDef,
} from "./inventory";
import type { ItemPaintView } from "./item-paint";
import type { HatchPetResponse } from "./pets/api";
import type { PetCopyView } from "./pets/copy-view";
import type { UnusualEffectView } from "./unusual-effects";

export const BULK_KINDS = [
	"chests",
	"cards",
	"collection",
	"contracts",
	"eggs",
	"feed",
	"lottery",
	"safe",
	"sell",
	"takeout",
] as const;
export type BulkKind = (typeof BULK_KINDS)[number];

/**
 * `stopped`: the player pressed Stop, nothing was left to work on, or the
 * groups kept failing on our side (`BULK_FAULT_CODE` in `failed`).
 */
export const BULK_STATUSES = ["running", "done", "stopped"] as const;
export type BulkStatus = (typeof BULK_STATUSES)[number];

/** Most chests or eggs one job opens; more than any account holds. */
export const BULK_MAX = 100_000;
/** `BulkFailure.code` of a thing skipped because our side kept failing. */
export const BULK_FAULT_CODE = "BULK_FAULT";
/** Up to this many chests or eggs open while the page waits, with the reel. */
export const BULK_REEL_MAX = 10;
/** Rows of one page of `GET /api/bulk-jobs/:id/drops`. */
export const BULK_DROPS_PAGE = 60;

/**
 * Every copy of one item a job gave (one row per item, Unusual effect and
 * Shiny mark). A pet is a row of its own: no two have the same genes.
 */
export interface BulkDrop {
	/** Dropped on top of the normal item (a Chemistry Set). */
	bonus: boolean;
	/** Inventory id, when the row is one copy: a hatched pet (#1997). */
	copyId?: string;
	count: number;
	/** Picture of the egg this pet came out of (#2001). */
	eggImage?: string;
	item: ItemDef;
	/** Stable key of the row within its job. */
	key: string;
	/** The best level a copy rolled; null when the item has no level. */
	level: number | null;
	/** The copies came painted (#309): a row of their own. */
	paint?: ItemPaintView;
	/** What this pet rolled, as it hatched. */
	pet?: PetCopyView;
	/** The copies are Shiny (#313): a row of their own. */
	shiny?: boolean;
	unusual: UnusualEffectView | null;
}

/** Why some of the chosen things did not go through, one row per reason. */
export interface BulkFailure {
	code: string;
	count: number;
	message: string;
}

export interface BulkJob {
	/** Started by the player's own setting (#2281), not by a press. */
	auto: boolean;
	/** The best item so far. */
	best: BulkDrop | null;
	createdAt: string;
	/** How many went through (chests opened, eggs hatched). */
	done: number;
	failed: BulkFailure[];
	finishedAt: string | null;
	id: string;
	kind: BulkKind;
	/** What was worked on, when it is one thing ("Series 1: The Nine"). */
	label: string | null;
	/** XP, gems and level-ups of the whole job, added up. */
	play: ArcadePlayReward | null;
	/** A small opening the page showed with the reel. */
	reel: boolean;
	/** The last group failed and is being tried again. */
	retrying: boolean;
	seen: boolean;
	status: BulkStatus;
	/** Stop was pressed; the group it is on still finishes. */
	stopping: boolean;
	/** How many the player chose. */
	total: number;
}

export interface BulkJobList {
	jobs: BulkJob[];
}

/**
 * What the drops list cannot say: the kept answer of a one-transaction kind,
 * the cards an auto craft used up, the XP of an Auto slot and the copies it
 * skipped, all rewards of the claimed contracts (their items are in the drops
 * list as well). Null for chests, for items taken out of the book and for pets
 * that were fed or put up for sale.
 */
export type BulkDetail =
	| { kind: "cards"; used: CraftBatchItem[] }
	| { kind: "collection"; skipped: AutoSlotSkipped[]; xp: number }
	/** `unpaid`: each contract that was closed without pay, with why. */
	| { kind: "contracts"; rewards: HubReward[]; unpaid?: string[] }
	| { kind: "lottery"; result: LotteryBatchResult }
	| { kind: "safe"; result: SafeBatchResult };

export interface BulkJobView {
	detail: BulkDetail | null;
	job: BulkJob;
}

/**
 * `POST /api/inventory/chests/jobs`. `key` is made once per press: the same
 * key again (a double click, a retry after a timeout) answers the same job.
 */
export interface ChestJobRequest {
	key: string;
	pick:
		| Extract<ChestOpenRequest, { ids: string[] }>
		| { count: number; itemId?: string };
}

/**
 * `POST /api/inventory/cards/jobs`: craft sets of one series and open their
 * supply crates; without `count` as many as the player's cards allow.
 */
export interface CardsJobRequest {
	count?: number;
	key: string;
	series: number;
}

/** `POST /api/progression/hub/contracts/claim-jobs`: finished runs to claim. */
export interface ContractsJobRequest {
	ids: string[];
	key: string;
}

/**
 * `POST /api/inventory/collection/take-out/jobs`: entries of the player's own
 * collection book (`slotId`) whose copies go back to the inventory (#1821).
 */
export interface TakeOutJobRequest {
	ids: string[];
	key: string;
}

/** `POST /api/pets/mine/feed-jobs` (#4585): one meal for each of these pets. */
export interface FeedPetsJobRequest {
	ids: string[];
	key: string;
}

/** `POST /api/pets/mine/sell-jobs` (#4585): a listing for each of these pets. */
export interface SellPetsJobRequest {
	items: { id: string; priceCents: number }[];
	key: string;
}

export interface BulkJobStart {
	job: BulkJob;
	/** False: a job of this kind was still running, and `job` is that one. */
	started: boolean;
}

export interface ChestJobStart extends BulkJobStart {
	/** The chests themselves when the job was small enough for the reel. */
	results: ChestResult[] | null;
}

/**
 * `POST /api/pets/hatch/jobs`: the chosen eggs, or the next `count` of one kind
 * (`itemId`) or of any. Wrapped eggs are never among the next ones.
 */
export type EggsJobRequest = ChestJobRequest;

export interface EggsJobStart extends BulkJobStart {
	/** Each egg with its pet when the job was small enough to wait for. */
	results: HatchPetResponse[] | null;
}

/** Chosen things that did not go through, for whatever reason. */
export const bulkFailedCount = (job: Pick<BulkJob, "failed">): number =>
	job.failed.reduce((sum, { count }) => sum + count, 0);

/** Chosen things nobody got to: the job was stopped, or none were left. */
export const bulkLeftCount = (
	job: Pick<BulkJob, "done" | "failed" | "total">
): number => Math.max(0, job.total - job.done - bulkFailedCount(job));
