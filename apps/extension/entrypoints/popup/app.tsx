import { plainPlayerName } from "@hype/contracts/colour-codes";
import { useCallback, useEffect, useState } from "react";

import { api, EXTENSION_VERSION, siteUrl } from "@/lib/api";
import { setBadge } from "@/lib/badge";
import { formatNumber } from "@/lib/format";
import { loadPopupData, type PopupData } from "@/lib/popup-data";

import { Balances, ErrorNotice, ServerList } from "./components";

const open = (path: string) => {
	browser.tabs.create({ url: siteUrl(path) });
	window.close();
};

/** Emitted next to the bundle by the license-notices Vite plugin (wxt.config.ts). */
const NOTICES_PATH = "/THIRD_PARTY_NOTICES.txt";

const openNotices = () => {
	// Not a public/ file, so WXT's typed PublicPath does not list it.
	browser.tabs.create({ url: browser.runtime.getURL(NOTICES_PATH as "/") });
	window.close();
};

const LINKS: [string, string][] = [
	["Servers", "/servers"],
	["Market", "/market"],
	["Forum", "/forum"],
	["Inventory", "/inventory"],
];

function Account({ data, onRetry }: { data: PopupData; onRetry: () => void }) {
	const { me, meError } = data;
	if (me) {
		return (
			<>
				<div className="row">
					<strong className="name truncate">
						{plainPlayerName(me.profile?.name) ||
							plainPlayerName(me.user.name) ||
							"Player"}
					</strong>
					<button
						className="pill"
						onClick={() => open("/notifications")}
						type="button"
					>
						{me.unreadNotifications > 0
							? `${formatNumber(me.unreadNotifications)} unread`
							: "No new notifications"}
					</button>
				</div>
				<Balances me={me} />
			</>
		);
	}
	if (meError) {
		return (
			<ErrorNotice
				message={`Could not load your account: ${meError}`}
				onRetry={onRetry}
			/>
		);
	}
	return (
		<div className="row">
			<span className="muted">Not signed in</span>
			<button className="primary" onClick={() => open("/login")} type="button">
				Sign in with Steam
			</button>
		</div>
	);
}

export default function App() {
	const [data, setData] = useState<PopupData | null>(null);
	const [loading, setLoading] = useState(true);

	const load = useCallback(async () => {
		setLoading(true);
		const next = await loadPopupData(api, EXTENSION_VERSION);
		setData(next);
		setLoading(false);
		if (!next.meError) {
			try {
				await setBadge(next.me ? next.me.unreadNotifications : null);
			} catch {
				// badge API unavailable
			}
		}
		if (next.me) {
			// Signed in: the background resumes per-minute polling (it backs
			// off while the site answers 401).
			browser.runtime.sendMessage("refresh-badge").catch(() => undefined);
		}
	}, []);

	useEffect(() => {
		load();
	}, [load]);

	const count = data?.count ?? null;

	return (
		<main aria-busy={loading}>
			<header>
				<button className="brand" onClick={() => open("/")} type="button">
					titan.tf
				</button>
				<span className="muted">
					{count ? `${formatNumber(count.total)} online` : ""}
				</span>
			</header>

			{data?.updateRequired ? (
				<p className="notice" role="status">
					This version of the extension is no longer supported. Update it from
					your browser's extension store.
				</p>
			) : null}

			{loading ? <p className="muted center">Loading…</p> : null}

			{!loading && data?.error ? (
				<ErrorNotice message={data.error} onRetry={load} />
			) : null}

			{loading || !data || data.error ? null : (
				<>
					<section>
						<Account data={data} onRetry={load} />
					</section>
					<section>
						<div className="row">
							<h2>Servers</h2>
							<span className="muted">
								{count
									? `${formatNumber(count.ingame)} in-game · ${count.servers} live`
									: ""}
							</span>
						</div>
						{data.serversError ? (
							<ErrorNotice
								message={`Could not load the servers: ${data.serversError}`}
								onRetry={load}
							/>
						) : (
							<ServerList servers={data.servers} />
						)}
					</section>
				</>
			)}

			<footer>
				{LINKS.map(([label, path]) => (
					<button key={path} onClick={() => open(path)} type="button">
						{label}
					</button>
				))}
			</footer>
			<p className="legal">
				<button onClick={openNotices} type="button">
					Open-source licenses
				</button>
			</p>
		</main>
	);
}
