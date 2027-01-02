// Shapes shared by the bulk job engine (./engine.ts) and its handlers.
import type { ArcadePlayReward } from "@hype/contracts/arcade-play";
import type {
	BulkDetail,
	BulkDrop,
	BulkFailure,
	BulkKind,
	BulkStatus,
} from "@hype/contracts/bulk-jobs";
import type { AutoSlotRules } from "@hype/contracts/collection-auto-slot";
import type { ChestResult, ItemDef } from "@hype/contracts/inventory";
import type { ItemPaintView } from "@hype/contracts/item-paint";
import type { HatchPetResponse } from "@hype/contracts/pets/api";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import type { mongoose } from "@hype/db";

import type { Owner } from "../inventory/items";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

/** What was chosen (packages/db models/bulk-jobs.ts). */
export interface BulkPick {
	ids?: ObjectId[];
	itemId?: ObjectId;
	/** The item of each of `ids`, to name a copy that is gone (Auto slot). */
	itemIds?: ObjectId[];
	/** The price of each of `ids` in cents (pets put up for sale). */
	prices?: number[];
	/** What an Auto slot must respect for every copy. */
	rules?: AutoSlotRules;
	series?: number;
}

/** What the chests of one name gave when they opened by themselves (#7029). */
export interface OpenedFrom {
	best: BulkDrop;
	/** How many items they gave. */
	given: number;
	/** The chest: "Rare Chest". */
	name: string;
	/** How many of them opened. */
	qty: number;
}

/** One `bulk_jobs` row as the services read it (lean). */
export interface BulkJobRow {
	_id: ObjectId;
	/** Runs by the player's setting (#2281): when it last got chests or eggs. */
	autoAt: Date | null;
	best: BulkDrop | null;
	createdAt: Date;
	detail: BulkDetail | null;
	done: number;
	failed: BulkFailure[];
	failedIds: ObjectId[];
	finishedAt: Date | null;
	key: string;
	kind: BulkKind;
	label: string | null;
	lockedUntil: Date;
	lockToken: string | null;
	nextAt: Date;
	pick?: BulkPick;
	play: ArcadePlayReward | null;
	reel: boolean;
	/** The best drop since the last chat line (#2281). */
	runBest: BulkDrop | null;
	/** Which chest gave what since the last chat line (#7029). */
	runFrom?: OpenedFrom[] | null;
	seen: boolean;
	status: BulkStatus;
	stopping: boolean;
	/** How many the chat already told of (#2281). */
	told: number;
	total: number;
	tries: number;
	unpaid: number;
	userId: ObjectId;
}

/** What an opening the page waits for gets back: a chest's or an egg's answer. */
export type BulkResult = ChestResult | HatchPetResponse;

/** Something a step gave the player, before the same items are added up. */
export interface BulkGain {
	bonus?: boolean;
	/** Its inventory id, when the copy is a drop of its own (a pet). */
	copyId?: string;
	count?: number;
	/** Picture of the egg the pet came out of (#2001). */
	eggImage?: string;
	/** The name of the chest or egg it came out of, when that opened by itself. */
	from?: string;
	item: ItemDef;
	level?: number | null;
	/** The paint it came with (#309). */
	paint?: ItemPaintView | null;
	/** What the pet rolled (#1997). */
	pet?: PetCopyView;
	/** A Shiny copy (#313). */
	shiny?: boolean | null;
	unusual?: UnusualEffectView | null;
	/** The name a weapon with random stats was rolled (#1838): each is a drop of its own. */
	weaponName?: string | null;
}

/** What one group did, saved in the group's own transaction. */
export interface BulkStep {
	/** Runs once the group is saved, for what must not be told before that. It must not throw. */
	after?: () => Promise<void>;
	/** The job's whole detail after this group (kinds that keep one). */
	detail?: BulkDetail;
	gains: BulkGain[];
	/** The openings themselves, for a job the page waits for. */
	results?: BulkResult[];
}

/** The next things to work on, at most `want`; none when nothing is left. */
export type BulkPicker = (job: BulkJobRow, want: number) => Promise<string[]>;

/** How the engine works off one kind of job. */
export interface BulkHandler {
	/** How many share one transaction. */
	groupSize: number;
	/** Whether what was done counts as play and is paid XP (chests). */
	paid: boolean;
	/** A picker for one claim of the job; it may keep what it read. */
	picker: (owner: Owner) => BulkPicker;
	/**
	 * The error refuses the thing itself (gone, not openable): it is skipped
	 * with its reason. Any other error is trouble, and the group is retried.
	 */
	refused: (error: unknown) => error is Error & { code: string };
	/** The job's detail with a skipped thing in it (kinds that name them). */
	skipped?: (
		job: BulkJobRow,
		unit: string,
		error: { message: string }
	) => Promise<BulkDetail>;
	/** Do `units` inside `session`, each exactly as its single action does. */
	work: (
		job: BulkJobRow,
		owner: Owner,
		units: readonly string[],
		session: Session
	) => Promise<BulkStep>;
}
