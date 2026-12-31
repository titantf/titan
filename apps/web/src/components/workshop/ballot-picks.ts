/**
 * The ticked answers the vote still has. An edit before the first ballot gives
 * every answer a new id: an old one has no box to untick any more, and the
 * server refuses a ballot that names it (#6092).
 */
export const stillOffered = (
	selected: readonly string[],
	options: readonly { id: string }[]
): string[] => selected.filter((id) => options.some((o) => o.id === id));
