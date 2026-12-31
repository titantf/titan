import { useFavorites } from "../lib/favorites";
import { useIdleBlock } from "../lib/game-run";
import { bestServer } from "../lib/home";
import { useAccount, useCommand, useServers } from "../lib/queries";
import { connectTarget, serverName } from "../lib/servers";
import { openSitePage } from "../lib/site-pages";

/**
 * The button of an Overcharge Storm (#1973), which is on every server: joins
 * the busiest one with a free seat, as Quick connect on Home. With none it
 * opens the server list.
 */
export function StormJoin({ className }: { className: string }) {
	const servers = useServers();
	const { favorites } = useFavorites();
	const connect = useCommand("connect_server");
	const blocked = useIdleBlock();
	const plus = useAccount().data?.plus ?? false;
	const best = bestServer(servers.data ?? [], favorites, plus);
	if (!best) {
		return (
			<button
				className={className}
				onClick={() => openSitePage("/servers")}
				type="button"
			>
				See servers
			</button>
		);
	}
	return (
		<button
			className={className}
			disabled={connect.isPending || Boolean(blocked)}
			onClick={() => connect.mutate({ address: connectTarget(best) })}
			title={blocked ?? serverName(best)}
			type="button"
		>
			Join best server
		</button>
	);
}
