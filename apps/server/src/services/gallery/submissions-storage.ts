// Where screenshot submissions keep their files: two buckets behind the
// shared upload interface (lib/upload-storage.ts).
//   pending  private R2 bucket titan-media-pending: the cleaned upload until
//            staff decide (the bucket deletes files after 7 days)
//   media    public R2 bucket titan-media (https://media.titan.tf): the
//            accepted picture's widths and original, in the gallery layout
//            (./images-keys.ts)
// The R2 driver below is the UploadStorage R2 driver lib/upload-storage.ts
// leaves room for. Without R2 credentials, development and the tests use
// two GridFS buckets; production stays closed instead (nothing would be
// public at the right address).
import { S3Client } from "bun";

import { ENV } from "../../env.server";
import { gridFsStorage, type UploadStorage } from "../../lib/upload-storage";
import { GALLERY_MEDIA_BASE } from "./images";

/** Pending object of a submission: never public, never guessable from the wall key. */
export const pendingKey = (submissionId: string) =>
	`submissions/${submissionId}.webp`;

export interface R2Settings {
	accessKeyId: string;
	accountId: string;
	mediaBucket: string;
	pendingBucket: string;
	secretAccessKey: string;
}

/** R2 settings from the environment, or null when any part is missing. */
export function r2Settings(env: Partial<Record<string, string>>): R2Settings | null {
	const accountId = env.R2_ACCOUNT_ID?.trim();
	const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
	const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
	if (!(accountId && accessKeyId && secretAccessKey)) {
		return null;
	}
	return {
		accessKeyId,
		accountId,
		mediaBucket: env.R2_MEDIA_BUCKET?.trim() || "titan-media",
		pendingBucket: env.R2_PENDING_BUCKET?.trim() || "titan-media-pending",
		secretAccessKey,
	};
}

const isMissing = (error: unknown) => {
	const code = (error as { code?: unknown } | null)?.code;
	return code === "NoSuchKey" || code === "ERR_S3_FILE_NOT_FOUND";
};

/** One R2 bucket as upload storage (S3 API, Bun's own client). */
export function r2Storage(settings: R2Settings, bucket: string): UploadStorage {
	const client = new S3Client({
		accessKeyId: settings.accessKeyId,
		bucket,
		endpoint: `https://${settings.accountId}.r2.cloudflarestorage.com`,
		secretAccessKey: settings.secretAccessKey,
	});
	return {
		async delete(key) {
			try {
				await client.delete(key);
			} catch (error) {
				if (!isMissing(error)) {
					throw error;
				}
			}
		},
		async get(key) {
			try {
				return new Uint8Array(await client.file(key).arrayBuffer());
			} catch (error) {
				if (isMissing(error)) {
					return null;
				}
				throw error;
			}
		},
		async put(key, bytes, meta) {
			await client.write(key, bytes, { type: meta.contentType });
		},
	};
}

export interface SubmissionStores {
	media: UploadStorage;
	/** Public address of a media object, null when media is not public (GridFS). */
	mediaUrl: (key: string) => string | null;
	pending: UploadStorage;
}

let cached: SubmissionStores | null | undefined;

/**
 * The buckets, or null when submissions are closed (production without R2
 * credentials). Read once per process.
 */
export function submissionStores(): SubmissionStores | null {
	if (cached !== undefined) {
		return cached;
	}
	const r2 = r2Settings(ENV as Partial<Record<string, string>>);
	if (r2) {
		const base = GALLERY_MEDIA_BASE.replace(/\/gallery$/, "");
		cached = {
			media: r2Storage(r2, r2.mediaBucket),
			mediaUrl: (key) => `${base}/${key}`,
			pending: r2Storage(r2, r2.pendingBucket),
		};
	} else if (ENV.NODE_ENV === "production") {
		cached = null;
	} else {
		cached = {
			media: gridFsStorage("gallery_media"),
			mediaUrl: () => null,
			pending: gridFsStorage("gallery_pending"),
		};
	}
	return cached;
}

/** Tests: use these buckets (null = closed); `undefined` reads the env again. */
export function setSubmissionStores(
	stores: SubmissionStores | null | undefined
): void {
	cached = stores;
}
