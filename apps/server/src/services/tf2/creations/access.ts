// Who may read and who may change one creation, as plain data (no Hono
// context): the routes pass the session user's id, never a request field.
// A refusal on a private document is a 404, the same answer as a missing
// slug, so nobody learns that a private document exists.

import type { Visibility } from "@hype/contracts/tf2-creations/common";

import { creationNotFound, Tf2CreationError } from "./errors";

interface Guarded {
	/** The owner, as the model stores it. */
	userId: { toString: () => string };
	visibility: Visibility;
}

export function ownsCreation(
	doc: Pick<Guarded, "userId">,
	viewerId: string | null
): boolean {
	return viewerId !== null && doc.userId.toString() === viewerId;
}

/** Public and unlisted documents are readable by anyone with the slug; private ones only by the owner. */
export function assertReadable(doc: Guarded, viewerId: string | null): void {
	if (doc.visibility === "private" && !ownsCreation(doc, viewerId)) {
		throw creationNotFound();
	}
}

/** Only the owner may change or delete a document. Others get 403, or 404 when it is private. */
export function assertOwner(doc: Guarded, userId: string): void {
	if (ownsCreation(doc, userId)) {
		return;
	}
	if (doc.visibility === "private") {
		throw creationNotFound();
	}
	throw new Tf2CreationError(
		403,
		"FORBIDDEN",
		"Only the owner can change this"
	);
}
