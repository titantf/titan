import type { InterestedState } from "@hype/contracts/interested";
import {
	type InterestedTarget,
	interestedKey,
} from "@hype/contracts/interested-limits";

import { apiGet } from "@/lib/api";
import { optionalRead } from "@/lib/optional-read";

/** Short: most pages know whom to ask for only after their main read. */
const WAIT_MS = 1500;

/**
 * Who wants to play `target`, for the first paint of its page. A read that
 * fails or takes long leaves the block to the browser: the page neither fails
 * nor waits because of it.
 */
export const readInterested = async (
	target: InterestedTarget
): Promise<InterestedState | undefined> =>
	(await optionalRead(
		apiGet<InterestedState>("/api/servers/interested", {
			target: interestedKey(target),
		}),
		WAIT_MS
	)) ?? undefined;
