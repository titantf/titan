// The steps that publish an accepted item (#679). Each can run again after a
// crash at any point: what it is about to create is written on the row
// first, a file that is there already is recognised, and nothing that exists
// is ever replaced. A step that cannot go on throws `PublishWait` (missing
// setting, not served yet) or `PublishRefused` (staff have to act).
import type { ShopCurrency } from "@hype/contracts/shop-currency";
import {
	GameContentFileModel,
	mongoose,
	StoreItemModel,
	SupplyOfferModel,
	type WorkshopPublishRow,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { otherCurrencyOf } from "../../commerce/items";
import { updateOffer } from "../../commerce/supply/offer-admin";
import { type ContentFileInput, contentUrl } from "../../content/manifest";
import {
	fileAt,
	PackPathTakenError,
	packBaseUrl,
	packFiles,
	patchPack,
} from "../../content/patch";
import type { ItemActor } from "../../inventory/staff-items/audit";
import { setStaffItemRetired } from "../../inventory/staff-items/lifecycle";
import { updateStaffItem } from "../../inventory/staff-items/mutations";
import { StaffItemError } from "../../inventory/staff-items/rules";
import { automaticActor } from "../../inventory/staff-items/workshop-backfill";
import { madeFilePath, makeGameFiles, needsArtFile } from "./file";
import type { GameFile } from "./game-file";
import { returnOwnReward } from "./pass-reward";
import { type RowFile, rowFiles, sameFiles } from "./row-files";
import {
	bucketFor,
	fastdlKey,
	fastdlUrl,
	LAUNCHER_PACK,
	PublishRefused,
	PublishWait,
	publishTargets,
} from "./targets";

/** One row being worked on. */
export interface PublishRun {
	files?: GameFile[];
	row: WorkshopPublishRow;
	/** Write to the row and read it back; throws when a newer request is there. */
	save: (set: Record<string, unknown>) => Promise<void>;
}

export interface StepResult {
	/** What `price` is in. */
	currency?: ShopCurrency;
	message: string;
	/** Credits in cents, or gems, the item is for sale at now. */
	price?: number;
	state: "done" | "skipped";
}
export type PublishStep = (run: PublishRun) => Promise<StepResult>;

export const done = (message = ""): StepResult => ({ message, state: "done" });
const skipped = (message = ""): StepResult => ({ message, state: "skipped" });

/** The shop step's message; the price goes beside it as a number (#1114). */
export const FOR_SALE = "For sale";

const PUBLISH_REASON = "Its Workshop files are published";
const RESTORE_REASON = "Accepted in the Workshop again";

/** Whose files these are in the buckets. */
export const ownerOf = (row: WorkshopPublishRow): string =>
	`workshop-${row._id}`;

interface PublishedItem {
	currency?: string | null;
	currencyPrice?: number | null;
	function?: string | null;
	price?: number | null;
	retiredAt?: Date | null;
	type?: string | null;
}

async function storeItem(row: WorkshopPublishRow): Promise<PublishedItem> {
	const item = await StoreItemModel.findById(row.itemId).lean<PublishedItem>();
	if (!item) {
		throw new PublishRefused("The store item is not there any more.");
	}
	return item;
}

/** The history's actor for what this job does. */
export async function publishActor(): Promise<ItemActor> {
	const actor = await automaticActor("Workshop publishing (automatic)");
	if (!actor) {
		throw new PublishWait("There is no root or admin account to record.");
	}
	return actor;
}

/** The game files, made once per run and always the ones that were checked. */
async function filesOf(
	run: PublishRun
): Promise<{ bytes: GameFile["bytes"]; file: RowFile }[]> {
	if (!run.files) {
		const files = await makeGameFiles(run.row.path, run.row);
		if (!sameFiles(run.row, files)) {
			throw new PublishRefused(
				`The ${run.row.picture ? "picture" : "sound"} converts to a different file than the one that was checked. Close the submission and accept it again.`
			);
		}
		run.files = files;
	}
	const made = run.files;
	return rowFiles(run.row).flatMap((file, index) => {
		const bytes = made[index]?.bytes;
		return bytes ? [{ bytes, file }] : [];
	});
}

/** What the row keeps about its files; a texture keeps the id it has. */
function keptFiles(
	row: WorkshopPublishRow,
	[first, second]: readonly GameFile[]
) {
	return {
		path: first?.path ?? "",
		sha256: first?.sha256 ?? "",
		texture: second
			? {
					entryId: row.texture?.entryId ?? new mongoose.Types.ObjectId(),
					packOwned: row.texture?.packOwned ?? false,
					sha256: second.sha256,
				}
			: null,
	};
}

export const checkStep: PublishStep = async (run) => {
	const { row } = run;
	const item = await storeItem(row);
	const path = madeFilePath(item, row);
	if (!path) {
		await run.save({ path: "" });
		return needsArtFile(item)
			? skipped(
					"This sprite was not made in the Item Designer: make sure its files are in the launcher pack and on FastDL."
				)
			: skipped("This item has no file.");
	}
	const started = Boolean(row.fastdlAt || row.launcherAt);
	if (!started && fileAt((await packFiles(LAUNCHER_PACK)) ?? [], path)) {
		await run.save({ path: "" });
		return skipped(`${path} is in the launcher pack already.`);
	}
	const files = await makeGameFiles(path, row);
	if (started && !sameFiles(row, files)) {
		throw new PublishRefused(
			`${row.path} is published already, but the item now needs another file. Close the submission and accept it again.`
		);
	}
	await run.save(keptFiles(row, files));
	run.files = files;
	return done(path);
};

/** A file step of an item without one has nothing to do. */
const withFile =
	(step: PublishStep): PublishStep =>
	(run) =>
		run.row.path === "" ? Promise.resolve(skipped()) : step(run);

const takenBy = (where: string, path: string) =>
	new PublishRefused(
		`${where} already has another file named ${path}. It was left as it is: give the item another function in the Item Editor, then retry.`
	);

export const fastdlStep = withFile(async (run) => {
	const bucket = bucketFor("fastdl");
	const files = await filesOf(run);
	let fresh = false;
	for (const { bytes, file } of files) {
		const { path, sha256 } = file;
		// biome-ignore lint/performance/noAwaitInLoops: the material before its texture, and nothing after a refusal
		const packed = await publishTargets().compress(bytes);
		await run.save({ fastdlAt: run.row.fastdlAt ?? new Date() });
		const put = await bucket.putNew(fastdlKey(path), packed, {
			contentType: "application/octet-stream",
			owner: ownerOf(run.row),
			sha256,
		});
		if (put === "taken") {
			throw takenBy("FastDL", path);
		}
		if (!(await publishTargets().served(fastdlUrl(path)))) {
			throw new PublishWait("Uploaded, but FastDL does not serve it yet.");
		}
		fresh ||= put !== "same";
	}
	return done(fresh ? "" : "The same file was there already.");
});

/** Its own id is the entry's: that is how the undo knows it. */
async function listFile({ entryId, path, type }: RowFile): Promise<void> {
	const listed = () =>
		GameContentFileModel.findOne({ path }, { enabled: 1 }).lean<{
			enabled?: boolean;
		}>();
	let entry = await listed();
	if (!entry) {
		try {
			await GameContentFileModel.create({
				_id: entryId,
				download: true,
				enabled: true,
				path,
				// The plugin that draws a material precaches it itself.
				precache: type === "sound",
				type,
			});
		} catch (error) {
			if (!isDuplicateKeyError(error)) {
				throw error;
			}
		}
		entry = await listed();
	}
	if (!entry?.enabled) {
		throw new PublishRefused(
			`${path} is turned off in the game servers' file list. Turn it on there, then retry.`
		);
	}
}

export const serversStep = withFile(async ({ row }) => {
	for (const file of rowFiles(row)) {
		// biome-ignore lint/performance/noAwaitInLoops: at most two files, in their order
		await listFile(file);
	}
	return done("Servers load it from their next map.");
});

/** Where the pack's files are, for one more file next to them. */
export function packTarget(
	files: readonly ContentFileInput[],
	path: string,
	sha256: string
): { key: string; url: string } {
	const base = packBaseUrl(files);
	if (!base) {
		throw new PublishWait(
			`The launcher pack "${LAUNCHER_PACK}" has no files to tell its download address from.`
		);
	}
	const url = contentUrl(base, path, sha256);
	return { key: decodeURIComponent(new URL(url).pathname.slice(1)), url };
}

async function addToPack(
	run: PublishRun,
	files: readonly ContentFileInput[],
	{ bytes, file }: { bytes: GameFile["bytes"]; file: RowFile }
): Promise<void> {
	const { path, sha256 } = file;
	const { key, url } = packTarget(files, path, sha256);
	const bucket = bucketFor("launcher");
	await run.save({
		launcherAt: run.row.launcherAt ?? new Date(),
		// Listed by someone else: theirs, and never taken out by the undo.
		[file.ownedField]: file.owned || !fileAt(files, path),
	});
	const put = await bucket.putNew(key, bytes, {
		contentType:
			file.type === "sound" ? "audio/mpeg" : "application/octet-stream",
		owner: ownerOf(run.row),
		sha256,
	});
	if (put === "taken") {
		throw takenBy("The launcher's downloads", path);
	}
	// First the file, then the list that names it: no launcher asks too early.
	if (!(await publishTargets().served(url))) {
		throw new PublishWait(
			"Uploaded, but its download address has no file yet."
		);
	}
	try {
		await patchPack(LAUNCHER_PACK, {
			add: { path, sha256, size: bytes.length, url },
		});
	} catch (error) {
		if (error instanceof PackPathTakenError) {
			throw takenBy("The launcher pack", path);
		}
		throw error;
	}
}

export const launcherStep = withFile(async (run) => {
	const files = await packFiles(LAUNCHER_PACK);
	if (!files) {
		throw new PublishWait(`There is no launcher pack "${LAUNCHER_PACK}".`);
	}
	for (const made of await filesOf(run)) {
		// biome-ignore lint/performance/noAwaitInLoops: each one changes the same pack
		await addToPack(run, files, made);
	}
	return done("Launchers download it with their next update.");
});

/**
 * Sets the price kept back until now. A price or a currency staff set
 * meanwhile is theirs and stays: an item never gets a price in both.
 */
async function setHeldPrice(
	{ heldCurrency = "credits", heldPrice, itemId }: WorkshopPublishRow,
	item: PublishedItem
): Promise<void> {
	if (
		heldPrice === null ||
		item.price ||
		item.currencyPrice ||
		(item.currency ?? "credits") !== heldCurrency
	) {
		return;
	}
	await updateStaffItem(await publishActor(), String(itemId), {
		...(heldCurrency === "gems"
			? { currencyPrice: heldPrice }
			: { price: heldPrice }),
		confirmOwned: true,
		reason: PUBLISH_REASON,
	}).catch((error: unknown) => {
		// It became a reward, or a look sold for credits, while its price was held:
		// staff pick one of the two.
		if (
			error instanceof StaffItemError &&
			(error.code === "ITEM_GEMS_REWARD" || error.code === "ITEM_GEMS_LOOK")
		) {
			throw new PublishRefused(error.message);
		}
		throw error;
	});
}

/**
 * Opens the Supply Store offer that waited for the files, or that the removal
 * ended (./undo), with the end it had. Without an end its sale starts now: it
 * is new to players. One that staff opened meanwhile stays as they set it.
 */
async function reopenOffer(run: PublishRun): Promise<void> {
	const { endedOffer } = run.row;
	if (!endedOffer) {
		return;
	}
	const { endsAt, offerId } = endedOffer;
	const ended = await SupplyOfferModel.exists({
		_id: offerId,
		endsAt: { $lte: new Date() },
	});
	if (ended) {
		await updateOffer(
			{ actor: await publishActor(), isRoot: true },
			String(offerId),
			endsAt ? { endsAt } : { endsAt, startsAt: new Date() }
		);
	}
	await run.save({ endedOffer: null });
}

export const shopStep: PublishStep = async (run) => {
	const { row } = run;
	const itemId = String(row.itemId);
	let item = await storeItem(row);
	if (row.retired) {
		if (item.retiredAt) {
			await setStaffItemRetired(
				await publishActor(),
				itemId,
				false,
				RESTORE_REASON
			);
		}
		await run.save({ retired: false });
	}
	await reopenOffer(run);
	await returnOwnReward(run, publishActor);
	if (row.heldPrice !== null) {
		await setHeldPrice(row, item);
		await run.save({ heldPrice: null });
	}
	item = await storeItem(row);
	if (item.retiredAt) {
		return done("The item is retired, so it is not for sale.");
	}
	const currency = otherCurrencyOf(item) ?? "credits";
	const price = currency === "credits" ? item.price : item.currencyPrice;
	return price
		? { ...done(FOR_SALE), currency, price }
		: done("Not for sale in the Shop: it has no price there.");
};
