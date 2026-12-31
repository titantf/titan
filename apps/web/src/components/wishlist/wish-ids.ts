/** The ids after a press on a heart: a new wish goes on top. */
export function toggledIds(
	ids: readonly string[],
	itemId: string,
	on: boolean
): string[] {
	const others = ids.filter((id) => id !== itemId);
	return on ? [itemId, ...others] : others;
}
