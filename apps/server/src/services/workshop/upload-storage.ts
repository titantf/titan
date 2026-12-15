// Where uploaded workshop sounds live: the server's upload storage
// (lib/upload-storage.ts) in its own GridFS bucket.
import { gridFsStorage, type UploadStorage } from "../../lib/upload-storage";

export type { UploadStorage } from "../../lib/upload-storage";

/** GridFS bucket of workshop sounds (`workshop_audio.files` / `.chunks`). */
export const WORKSHOP_AUDIO_BUCKET = "workshop_audio";

let storage: UploadStorage = gridFsStorage(WORKSHOP_AUDIO_BUCKET);

/** The storage driver in use. */
export const uploadStorage = (): UploadStorage => storage;

/** Swap the driver (tests: a storage that fails). Returns the previous one. */
export function setUploadStorage(next: UploadStorage): UploadStorage {
	const previous = storage;
	storage = next;
	return previous;
}

/** Storage key of an upload's bytes. */
export const uploadKey = (uploadId: string): string =>
	`workshop/audio/${uploadId}.wav`;
