import {
	formatCredits,
	formatNumber,
	seatsText,
	serverLine,
} from "@/lib/format";
import type { Me, ServerView } from "@/lib/types";

export function Balances({ me }: { me: Me }) {
	const items: [label: string, icon: string, value: string][] = [
		["Credits", "credits", formatCredits(me.balances.credits)],
		["Gems", "gems", formatNumber(me.balances.gems)],
		["Lucky coins", "luckycoins", formatNumber(me.balances.luckycoins)],
		["Reward tickets", "tickets", formatNumber(me.balances.tickets)],
	];
	return (
		<div className="grid">
			{items.map(([label, icon, value]) => (
				<div className="stat" key={label}>
					<span className="muted">{label}</span>
					<strong>
						{/* biome-ignore lint/performance/noImgElement: no next/image here; the bundled coin art */}
						<img alt="" height={16} src={`/currency/${icon}.webp`} width={16} />
						{value}
					</strong>
				</div>
			))}
		</div>
	);
}

export function ServerList({ servers }: { servers: ServerView[] }) {
	if (servers.length === 0) {
		return <p className="muted empty">No live servers right now.</p>;
	}
	return (
		<ul>
			{servers.map((s) => (
				<li key={s.serverId}>
					{/* A popup cannot leave its own page: a plain link does nothing there. */}
					<a
						href={s.connectUrl}
						rel="noopener"
						target="_blank"
						title={`Connect to ${s.address}`}
					>
						<span className="server">
							<span className="truncate">
								{s.state?.hostname || s.alias || s.address}
							</span>
							<span className="muted truncate">{serverLine(s)}</span>
						</span>
						<span className="count">{seatsText(s)}</span>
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
