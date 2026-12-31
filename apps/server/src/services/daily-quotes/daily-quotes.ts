// Quote of the day (titantf/titan#195). The first read of a UTC day picks a
// quote and saves it for that day, so every server and the website show the
// same one until 00:00 UTC. Editing a quote or switching it off counts from
// the next day; only removing today's quote makes the next read pick again.
// Every staff change is in the staff log with the full words.
import {
	DAILY_QUOTE_LIMITS,
	type DailyQuote,
	type DailyQuoteChangeValues,
	type DailyQuoteInput,
	type StaffDailyQuote,
} from "@hype/contracts/daily-quotes";
import { utcDay } from "@hype/contracts/utc-day";
import { DailyQuoteModel, DailyQuotePickModel, type mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import {
	changedMeanwhile,
	nextVersion,
	versionFilter,
	versionOf,
} from "../../lib/edit-version";
import { conflict, notFound } from "../../lib/errors";
import { logStaffAction, type StaffActor } from "../admin/logs";

/** Staff can remove a quote while it is being picked; then pick again. */
const PICK_ATTEMPTS = 3;

interface QuoteDoc extends DailyQuote {
	_id: mongoose.Types.ObjectId;
	enabled: boolean;
	updatedAt?: Date;
}

interface PickDoc extends DailyQuote {
	_id: string;
	quoteId: mongoose.Types.ObjectId;
}

const said = ({ speaker, text }: DailyQuote) => `"${text}" by ${speaker}`;

/** The last UTC day each quote was shown, by quote id. */
async function lastShown(): Promise<Map<string, string>> {
	const rows = await DailyQuotePickModel.aggregate<{
		_id: mongoose.Types.ObjectId;
		day: string;
	}>([{ $group: { _id: "$quoteId", day: { $max: "$_id" } } }]);
	return new Map(rows.map((row) => [String(row._id), row.day]));
}

const readPick = (day: string) =>
	DailyQuotePickModel.findById(day).lean<PickDoc>();

/**
 * The enabled quote that was shown longest ago, any of them when several never
 * were: no quote comes back before every other one had its day.
 */
async function nextQuote(): Promise<QuoteDoc | null> {
	const quotes = await DailyQuoteModel.find({ enabled: true })
		.limit(DAILY_QUOTE_LIMITS.quotes)
		.lean<QuoteDoc[]>();
	if (quotes.length === 0) {
		return null;
	}
	const shown = await lastShown();
	const dayOf = (quote: QuoteDoc) => shown.get(String(quote._id)) ?? "";
	let oldest = dayOf(quotes[0] as QuoteDoc);
	for (const quote of quotes) {
		const day = dayOf(quote);
		if (day < oldest) {
			oldest = day;
		}
	}
	const due = quotes.filter((quote) => dayOf(quote) === oldest);
	return due[Math.floor(Math.random() * due.length)] ?? null;
}

/** Save `quote` for `day` unless the day has one already. */
async function savePick(day: string, quote: QuoteDoc): Promise<void> {
	try {
		await DailyQuotePickModel.updateOne(
			{ _id: day },
			{
				$setOnInsert: {
					quoteId: quote._id,
					speaker: quote.speaker,
					text: quote.text,
				},
			},
			{ upsert: true }
		);
	} catch (error) {
		// Another server's read saved this day first: its pick counts.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
}

/** The quote of the UTC day holding `now`; null while no quote is enabled. */
export async function quoteOfTheDay(
	now = new Date()
): Promise<DailyQuote | null> {
	const day = utcDay(now);
	let pick = await readPick(day);
	for (let attempt = 0; !pick && attempt < PICK_ATTEMPTS; attempt += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: a new try only after the last one failed
		const quote = await nextQuote();
		if (!quote) {
			return null;
		}
		await savePick(day, quote);
		if (await DailyQuoteModel.exists({ _id: quote._id })) {
			pick = await readPick(day);
		} else {
			// Removed since it was read, so its day may not start with it.
			await DailyQuotePickModel.deleteOne({ _id: day, quoteId: quote._id });
		}
	}
	return pick ? { speaker: pick.speaker, text: pick.text } : null;
}

const toStaffQuote = (
	id: string,
	quote: DailyQuoteInput & { updatedAt?: Date },
	lastShownOn: string | null,
	now: Date
): StaffDailyQuote => ({
	enabled: quote.enabled,
	id,
	lastShownOn,
	speaker: quote.speaker,
	text: quote.text,
	today: lastShownOn === utcDay(now),
	version: versionOf(quote),
});

/** Every quote, by speaker. */
export async function listDailyQuotes(
	now = new Date()
): Promise<StaffDailyQuote[]> {
	const [docs, shown] = await Promise.all([
		DailyQuoteModel.find({})
			.sort({ speaker: 1, text: 1 })
			.limit(DAILY_QUOTE_LIMITS.quotes)
			.lean<QuoteDoc[]>(),
		lastShown(),
	]);
	return docs.map((doc) => {
		const id = String(doc._id);
		return toStaffQuote(id, doc, shown.get(id) ?? null, now);
	});
}

/** The same words by the same speaker are in the list once. */
function refuseDuplicate(error: unknown): never {
	if (isDuplicateKeyError(error)) {
		throw conflict("This quote is already in the list.");
	}
	throw error;
}

export async function createDailyQuote(
	actor: StaffActor,
	input: DailyQuoteInput,
	now = new Date()
): Promise<StaffDailyQuote> {
	const count = await DailyQuoteModel.countDocuments({});
	if (count >= DAILY_QUOTE_LIMITS.quotes) {
		throw conflict(
			`The list holds at most ${DAILY_QUOTE_LIMITS.quotes} quotes. Remove one first.`
		);
	}
	const doc = await DailyQuoteModel.create({
		...input,
		createdById: actor.id,
	}).catch(refuseDuplicate);
	const id = String(doc._id);
	await logStaffAction(actor, `added the daily quote ${said(input)} (${id})`);
	return toStaffQuote(id, { ...input, updatedAt: doc.updatedAt }, null, now);
}

/**
 * Change what is sent and leave the rest; with a `version`, only while nobody
 * changed the quote since. A day that already shows it keeps the words it
 * began with.
 */
export async function updateDailyQuote(
	actor: StaffActor,
	id: string,
	{ version, ...change }: DailyQuoteChangeValues,
	now = new Date()
): Promise<StaffDailyQuote> {
	const updatedAt = nextVersion(version);
	const old = await DailyQuoteModel.findOneAndUpdate(
		{ _id: id, ...versionFilter(version) },
		{ $set: { ...change, updatedAt } },
		// The time is set here, so the answer has the one that is stored.
		{ returnDocument: "before", timestamps: false }
	)
		.lean<QuoteDoc>()
		.catch(refuseDuplicate);
	if (!old) {
		throw (await DailyQuoteModel.exists({ _id: id }))
			? changedMeanwhile("quote")
			: notFound("Quote not found");
	}
	const next = { ...old, ...change, updatedAt };
	const switched = next.enabled ? "on" : "off";
	await logStaffAction(
		actor,
		said(old) === said(next)
			? `switched ${switched} the daily quote ${said(next)} (${id})`
			: `changed the daily quote ${said(old)} to ${said(next)}, switched ${switched} (${id})`
	);
	const shown = await lastShown();
	return toStaffQuote(id, next, shown.get(id) ?? null, now);
}

/** Take a quote out for good. When it is today's, the next read picks another. */
export async function removeDailyQuote(
	actor: StaffActor,
	id: string,
	now = new Date()
): Promise<void> {
	const doc = await DailyQuoteModel.findOneAndDelete({
		_id: id,
	}).lean<QuoteDoc>();
	if (!doc) {
		throw notFound("Quote not found");
	}
	await DailyQuotePickModel.deleteOne({ _id: utcDay(now), quoteId: doc._id });
	await logStaffAction(actor, `removed the daily quote ${said(doc)} (${id})`);
}
