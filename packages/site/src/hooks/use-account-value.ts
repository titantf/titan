"use client";

import type { Me } from "@/lib/types";
import { useMe } from "./use-me";
import { useStoredValue } from "./use-stored-value";

/**
 * Where this browser keeps `name` for one account: the next player on the same
 * browser has a value of their own, and so has a visitor who is signed out.
 * Null while the account is still loading (`undefined`): nothing is read or
 * written then, so no value of somebody else shows for a moment.
 */
export function accountKey(
	name: string,
	me: { user: Pick<Me["user"], "id"> } | null | undefined
): string | null {
	return me === undefined ? null : `${name}:${me?.user.id ?? "guest"}`;
}

/** `accountKey` for the viewer. */
export const useAccountKey = (name: string): string | null =>
	accountKey(name, useMe().data);

/** `useStoredValue` for something that belongs to the viewer's account. */
export const useAccountValue = (name: string) =>
	useStoredValue(useAccountKey(name));
