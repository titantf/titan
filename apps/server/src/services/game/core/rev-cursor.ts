// The rev watcher's checkpoint (`GameRevCursor`, ARCHITECTURE.md §7.2): the
// resume token of the last applied change batch and when it was saved.
import { GameRevCursorModel } from "@hype/db";

const CURSOR_KEY = "game-revs";

/** The saved checkpoint (null before the first batch). */
export const readRevCursor = () =>
	GameRevCursorModel.findOne({ key: CURSOR_KEY }).lean();

/** Save the resume token of the batch just applied. */
export async function saveRevCursor(resumeToken: unknown): Promise<void> {
	await GameRevCursorModel.updateOne(
		{ key: CURSOR_KEY },
		{ $set: { resumeToken, updatedAt: new Date() } },
		{ upsert: true }
	);
}

/** Drop a resume token that left the oplog (the stream then starts from now). */
export async function dropResumeToken(): Promise<void> {
	await GameRevCursorModel.updateOne(
		{ key: CURSOR_KEY },
		{ $unset: { resumeToken: 1 } }
	);
}
