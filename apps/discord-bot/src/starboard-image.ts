// The picture a starboard post shows. One marked as a spoiler is left out: an
// embed cannot cover it, so the starboard would show it to everyone. The post
// links to the message, where it is still covered.
import { field } from "./dm-reply";

const IMAGE_TYPE = /^image\//;
const IMAGE_NAME = /\.(png|jpe?g|gif|webp)$/i;
const SPOILER_NAME = /^SPOILER_/;
/** 1 << 3: IS_SPOILER among the flags of an attachment. */
const SPOILER_FLAG = 8;

function isSpoiler(attachment: unknown, name: string): boolean {
	const flags = field(attachment, "flags");
	return (
		SPOILER_NAME.test(name) ||
		(typeof flags === "number" && Math.floor(flags / SPOILER_FLAG) % 2 === 1)
	);
}

/** The address of the first picture of a message that is no spoiler, or null. */
export function firstImage(message: unknown): string | null {
	const attachments = field(message, "attachments");
	if (!Array.isArray(attachments)) {
		return null;
	}
	for (const a of attachments) {
		const url = field(a, "url");
		const type = field(a, "content_type");
		const name = String(field(a, "filename") ?? "");
		if (
			typeof url === "string" &&
			(IMAGE_TYPE.test(String(type ?? "")) || IMAGE_NAME.test(name)) &&
			!isSpoiler(a, name)
		) {
			return url;
		}
	}
	return null;
}
