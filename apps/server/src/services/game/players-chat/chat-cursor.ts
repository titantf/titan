// Where a game server's next chat call goes on after a catch-up read (./chat.ts).

/**
 * The cursor after `rows`, missed lines read from the database. After a full
 * page it has no live place, so the next call reads on from the last line.
 */
export function catchUpCursor(
	rows: readonly { _id: unknown }[],
	limit: number,
	place: string
): string {
	const id = String(rows.at(-1)?._id);
	return rows.length < limit ? `${id}.${place}` : id;
}
