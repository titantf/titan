import { reopenStoppedAccepts } from "../services/gallery/submissions-take-back";
import { sweepVideoUploads } from "../services/gallery/videos-upload";
import { defineJob } from "./types";

/**
 * What stopped half way for the photo wall. Videos nobody sent a part of for a
 * day (#1141): what was sent goes from the private bucket, with the row.
 * Accepts whose server stopped: the post waits for staff again and nothing of
 * it stays public. One that fails is tried again by a later run.
 */
export const galleryVideoSweepJob = defineJob({
	name: "gallery-video-sweep",
	partFailed:
		"Some photo wall posts that stopped half way were not cleaned up, so a video nobody decided on may still be public. It tries again within 20 minutes.",
	async run(ctx) {
		const accepts = await reopenStoppedAccepts(ctx.startedAt);
		const uploads = await sweepVideoUploads(ctx.startedAt);
		const result = {
			dropped: uploads.dropped,
			failed: accepts.failed + uploads.failed,
			reopened: accepts.reopened,
		};
		ctx.log("unfinished photo wall posts cleaned up", result);
		return result;
	},
	schedule: "3-59/10 * * * *",
});
