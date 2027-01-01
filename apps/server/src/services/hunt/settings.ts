// What the hunts do by themselves (#2027): one settings row. Staff change it
// on /admin/hunts; the defaults apply until then, with both switches off.
import type { HuntRunView } from "@hype/contracts/hunt";
import {
	HUNT_RUN_DEFAULTS,
	type HuntSettings,
	type HuntSettingsSave,
	huntSettingsInputSchema,
} from "@hype/contracts/hunt-run";
import {
	HUNT_SETTINGS_KEY,
	HuntSettingsModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { nowText } from "../../lib/unseen-changes";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { mergeSettings } from "../commerce/settings-conflict";
import { DAY_MS } from "../game/players-chat/util";
import { rewriteCardText } from "./cards";
import {
	type HuntDoc,
	type Id,
	iso,
	itemsById,
	lastEnded,
	runningHunt,
} from "./hunts";
import { checkPrize } from "./prizes";

type Session = mongoose.ClientSession;

export interface HuntSettingsDoc extends Omit<HuntSettings, "queue"> {
	/** Staff know that no prize was left after this hunt. */
	emptyAfter: number | null;
	queue: Id[];
}

export async function huntSettings(
	session?: Session
): Promise<HuntSettingsDoc> {
	const row = await HuntSettingsModel.findOne(
		{ key: HUNT_SETTINGS_KEY },
		null,
		{ session }
	).lean<Partial<HuntSettingsDoc>>();
	const base = HUNT_RUN_DEFAULTS;
	return {
		auto: row?.auto ?? base.auto,
		emptyAfter: row?.emptyAfter ?? null,
		lengthDays: row?.lengthDays ?? base.lengthDays,
		newHolderHours: row?.newHolderHours ?? base.newHolderHours,
		queue: row?.queue ?? [],
		restDays: row?.restDays ?? base.restDays,
		returnDays: row?.returnDays ?? base.returnDays,
		returns: row?.returns ?? base.returns,
		warnDays: row?.warnDays ?? base.warnDays,
	};
}

/** Days without play until a card goes back; null when none does. */
export const returnDaysOf = (settings: HuntSettingsDoc): number | null =>
	settings.returns ? settings.returnDays : null;

/** When the hunt after `last` may start: at once when there was none. */
export const nextStartAt = (
	settings: Pick<HuntSettingsDoc, "restDays">,
	last: HuntDoc | null,
	now: Date
): Date =>
	last?.endedAt
		? new Date(last.endedAt.getTime() + settings.restDays * DAY_MS)
		: now;

/** The hunt that starts next by itself; null when none does. */
export async function nextHunt(
	settings: HuntSettingsDoc,
	now: Date
): Promise<{ at: Date; prizeItemId: Id } | null> {
	const [prizeItemId] = settings.queue;
	if (!(settings.auto && prizeItemId) || (await runningHunt())) {
		return null;
	}
	return { at: nextStartAt(settings, await lastEnded(), now), prizeItemId };
}

/** The settings as the staff page shows them. */
export async function huntRun(now: Date = new Date()): Promise<HuntRunView> {
	const { emptyAfter: _, queue, ...rest } = await huntSettings();
	const [items, next] = await Promise.all([
		itemsById(queue),
		nextHunt({ ...rest, emptyAfter: null, queue }, now),
	]);
	return {
		...rest,
		nextAt: iso(next?.at),
		queue: queue.flatMap((id) => items.get(String(id)) ?? []),
	};
}

const NAMES = [
	"auto",
	"lengthDays",
	"newHolderHours",
	"restDays",
	"returnDays",
	"returns",
	"warnDays",
] as const satisfies readonly (keyof HuntSettings)[];

async function queueText(ids: readonly Id[], session: Session) {
	const rows = await StoreItemModel.find(
		{ _id: { $in: ids } },
		{ name: 1 },
		{ session }
	).lean<{ _id: Id; name: string }[]>();
	const names = ids.map(
		(id) => rows.find((row) => row._id.equals(id))?.name ?? String(id)
	);
	return `prizes: ${names.join(", ") || "none"}`;
}

/** What a refused save says of a setting that somebody else changed. */
const SETTING_NOW: Record<string, (value: unknown) => string> = {
	auto: (on) => nowText("Start hunts", on ? "on" : "off"),
	lengthDays: (n) => nowText("Longest hunt", `${n} days`),
	newHolderHours: (n) => nowText("New holder", `${n} hours`),
	queue: () => "The list of prizes is different now",
	restDays: (n) => nowText("Time between hunts", `${n} days`),
	returnDays: (n) => nowText("Card goes back", `${n} days`),
	returns: (on) => nowText("Put cards back into play", on ? "on" : "off"),
	warnDays: (n) => nowText("Notice", `${n} days`),
};

/** The queue as one text: its order counts, which a list does not say. */
type QueueAsText = Omit<HuntSettings, "queue"> & { queue: string };

const idsIn = (queue: string): string[] => (queue ? queue.split(",") : []);

const withQueueText = ({ queue, ...rest }: HuntSettings): QueueAsText => ({
	...rest,
	queue: [...new Set(queue.map((id) => id.toLowerCase()))].join(),
});

/** What to store when a form that started from `seen` sends `sent`. */
function mergedSettings(
	{ seen, ...sent }: HuntSettingsSave,
	{ emptyAfter: _, queue, ...stored }: HuntSettingsDoc
): QueueAsText {
	return mergeSettings<QueueAsText>({
		contract: {
			safeParse: (value) => {
				const merged = value as QueueAsText;
				return huntSettingsInputSchema.safeParse({
					...merged,
					queue: idsIn(merged.queue),
				});
			},
		},
		nowText: (name, value) =>
			SETTING_NOW[name]?.(value) ?? nowText(name, String(value)),
		seen: seen && withQueueText(seen),
		sent: withQueueText(sent),
		stored: withQueueText({ ...stored, queue: queue.map(String) }),
	});
}

/**
 * `PUT /api/admin/hunts/settings`. With `seen` a setting that somebody else
 * (or the start of a hunt) changed meanwhile refuses the save, and the others
 * stay as they are stored.
 */
export async function saveHuntSettings(
	actor: StaffActor,
	input: HuntSettingsSave
): Promise<void> {
	const returnDays = await withTransaction(async (session) => {
		const before = await huntSettings(session);
		const { queue: wanted, ...next } = mergedSettings(input, before);
		const queue = idsIn(wanted).map((id) => new mongoose.Types.ObjectId(id));
		const had = new Set(before.queue.map(String));
		for (const id of queue) {
			// One that stays may have become unfit; the start looks again.
			if (!had.has(String(id))) {
				// biome-ignore lint/performance/noAwaitInLoops: one session, twenty at most
				await checkPrize(id, 0, session);
			}
		}
		const changes: string[] = NAMES.filter(
			(name) => before[name] !== next[name]
		).map((name) => `${name} ${before[name]} -> ${next[name]}`);
		if (before.queue.map(String).join() !== queue.map(String).join()) {
			changes.push(await queueText(queue, session));
		}
		const rule = next.returns ? next.returnDays : null;
		if (changes.length === 0) {
			return rule;
		}
		await HuntSettingsModel.updateOne(
			{ key: HUNT_SETTINGS_KEY },
			{ $set: { ...next, queue, updatedBy: actor.id } },
			{ session, upsert: true }
		);
		await logStaffAction(
			actor,
			`changed what The Hunt does by itself (${changes.join("; ")})`,
			{ session }
		);
		return rule;
	});
	// The cards of the running hunt say the rule in their text.
	const hunt = await runningHunt();
	if (hunt) {
		await rewriteCardText(hunt.number, returnDays);
	}
}
