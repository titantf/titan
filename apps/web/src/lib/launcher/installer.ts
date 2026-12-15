/**
 * The check that an installer the feed lists is really on the downloads
 * origin before the site offers it: a feed can name a file that was never
 * uploaded, and an inline `sha256` in the feed means no other request would
 * ever touch the file. The URL has already passed isReleaseFile.
 */
import {
	answerFailure,
	type DownloadsFetch,
	type Failure,
	type FetchFailure,
	sendDownload,
} from "./downloads-fetch";

/** Statuses that mean the host does not take HEAD; a one-byte GET is tried then. */
const NO_HEAD = new Set([405, 501]);
/** The one-byte GET: a host that honours Range answers 206, one that ignores it 200. */
export const INSTALLER_PROBE_RANGE = "bytes=0-0";

const isSuccess = (status: number) => status >= 200 && status < 300;

/**
 * Whether the installer at `fileUrl` answers: a HEAD inside the load's
 * shared deadline (`signal`), no redirects, any 2xx. A host that refuses
 * HEAD (405, 501) gets one GET of the first byte instead, and its body is
 * dropped unread. Never throws.
 */
export async function checkInstaller(
	fileUrl: string,
	fetcher: DownloadsFetch,
	signal: AbortSignal
): Promise<{ ok: true } | Failure<FetchFailure>> {
	const url = new URL(fileUrl);
	const head = await sendDownload(fetcher, url, {
		accept: "*/*",
		method: "HEAD",
		signal,
	});
	if (!head.ok) {
		return head;
	}
	if (!NO_HEAD.has(head.response.status)) {
		return answerFailure(head.response, isSuccess) ?? { ok: true };
	}
	const ranged = await sendDownload(fetcher, url, {
		accept: "*/*",
		range: INSTALLER_PROBE_RANGE,
		signal,
	});
	if (!ranged.ok) {
		return ranged;
	}
	await ranged.response.body?.cancel().catch(() => undefined);
	return answerFailure(ranged.response, isSuccess) ?? { ok: true };
}
