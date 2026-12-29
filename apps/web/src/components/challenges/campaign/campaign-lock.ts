// What a locked campaign waits for, as the lines of the shared lock panel
// (#4896): a date, the event's server, other campaigns with how far they are,
// or gems.
import {
	campaignHref,
	campaignSearchHref,
	type LockStep,
} from "@/components/contract-lock/lock-model";

import { startsAt, waitsForEvent } from "../hub-search";
import type { Hub, HubSet } from "../types";
import {
	isStepDone,
	priceWords,
	startWords,
	unlockPrice,
} from "./campaign-model";

/** `lockedBy` has only names: the campaign with one, if the page has it. */
export type FindCampaign = (name: string) => HubSet | undefined;

export function finderOf(hub: Hub): FindCampaign {
	const byName = new Map<string, HubSet>();
	for (const { sets } of hub.categories) {
		for (const set of sets) {
			if (!byName.has(set.name)) {
				byName.set(set.name, set);
			}
		}
	}
	return (name) => byName.get(name);
}

const plainStep = (
	key: string,
	text: string,
	href: string | null = null
): LockStep => ({ count: null, done: false, href, key, text });

/** "Finish Act I", with its steps done, and a link to it. */
function finishStep(name: string, before: HubSet | undefined): LockStep {
	const text = `Finish ${name}`;
	if (!before) {
		return plainStep(name, text, campaignSearchHref(name));
	}
	const need = before.challenges.length;
	const have = before.challenges.filter(isStepDone).length;
	return {
		...plainStep(name, text, campaignHref(before.id)),
		// The server still waits for it, so a full count would only confuse.
		count: have < need ? { have, need } : null,
	};
}

/** Everything `set` waits for; empty when it is open. */
export function campaignLock(
	set: HubSet,
	nowMs: number,
	find: FindCampaign
): LockStep[] {
	const price = unlockPrice(set);
	if (price !== null) {
		return [plainStep("gems", priceWords(set, price, nowMs))];
	}
	const start = startsAt(set);
	return [
		...(start ? [plainStep("start", startWords(start, nowMs))] : []),
		...(waitsForEvent(set)
			? [
					plainStep(
						"event",
						"Join the event server",
						set.event ? `/events/${set.event.id}` : null
					),
				]
			: []),
		...set.lockedBy.map((name) => finishStep(name, find(name))),
	];
}
