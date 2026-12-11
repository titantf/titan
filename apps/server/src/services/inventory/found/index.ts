// The found-items inbox (TF2's "You have found a new item!"). One writer
// (`recordFound`, inside every grant's transaction), one claim (`claimFound`,
// website or game, exactly once), derived awards announced once.
export { claimFound, unseenEntries } from "./claim";
export {
	type DerivedAward,
	type DerivedAwardCheck,
	ownedDerivedAwards,
	pendingDerivedAwards,
	registerDerivedAwardCheck,
	unregisterDerivedAwardCheck,
} from "./derived";
export { claimFoundForGame, listFound, markFoundSeen } from "./inbox";
export {
	FOUND_HREF,
	FOUND_NOTIFICATION_TYPE,
	itemRefs,
	recordFound,
	recordUnboxed,
} from "./record";
export type {
	FoundBatch,
	FoundNotice,
	FoundOwner,
	FoundRecipient,
	FoundRef,
} from "./types";
