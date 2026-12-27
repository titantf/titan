/**
 * The quiet line under a player: another name and the SteamID. When both do
 * not fit beside each other, the SteamID goes on a line of its own: staff read
 * and compare it, so it is never cut. Only the name is.
 */
export function NameAndId({
	name,
	steamId,
}: {
	name: string;
	steamId: string;
}) {
	return (
		<span className="flex flex-wrap gap-x-2">
			<span className="max-w-full truncate">{name}</span>
			<span>{steamId}</span>
		</span>
	);
}
