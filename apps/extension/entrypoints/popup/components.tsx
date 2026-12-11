import { formatCredits, formatNumber } from "@/lib/format";
import type { Me, ServerView } from "@/lib/types";

export function Balances({ me }: { me: Me }) {
	const items: [string, string][] = [
		["Credits", formatCredits(me.balances.credits)],
		["Gems", formatNumber(me.balances.gems)],
		["Lucky coins", formatNumber(me.balances.luckycoins)],
		["Tokens", formatNumber(me.balances.tokens)],
	];
	return (
		<div className="grid">
			{items.map(([label, value]) => (
				<div className="stat" key={label}>
					<span className="muted">{label}</span>
					<strong>{value}</strong>
				</div>
			))}
		</div>
	);
}

export function ServerList({ servers }: { servers: ServerView[] }) {
	if (servers.length === 0) {
		return <p className="muted">No live servers right now.</p>;
	}
	return (
		<ul>
			{servers.map((s) => (
				<li key={s.serverId}>
					<a href={s.connectUrl} title={`Connect to ${s.address}`}>
						<span className="truncate">
							{s.state?.hostname || s.alias || s.address}
						</span>
						<span className="mono">
							{s.state ? `${s.state.players}/${s.state.slots}` : ""}
						</span>
					</a>
				</li>
			))}
		</ul>
	);
}

export function ErrorNotice({
	message,
	onRetry,
}: {
	message: string;
	onRetry: () => void;
}) {
	return (
		<div className="notice" role="alert">
			<span className="muted">{message}</span>
			<button className="pill" onClick={onRetry} type="button">
				Try again
			</button>
		</div>
	);
}
