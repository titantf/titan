import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";

import { formatNumber } from "@/lib/format";

import { AuthorAvatar, profileHref } from "./author";
import type { HomePanel } from "./types";

const fmtDate = (iso: string) =>
	new Date(iso).toLocaleDateString("en-US", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});

/** Right column of the activity page (legacy api/home.html: news, online, stats). */
export function HomeSidePanel({ data }: { data: HomePanel }) {
	const news = [
		...data.news.blogs.map((b) => ({
			date: b.publishedAt,
			href: `/blog/${b.id}` as Route,
			id: `b${b.id}`,
			kind: "Blog",
			pinned: b.pinned,
			title: b.title,
		})),
		...data.news.patches.map((p) => ({
			date: p.publishedAt,
			href: `/patches/${encodeURIComponent(p.number)}` as Route,
			id: `p${p.id}`,
			kind: "Patch",
			pinned: p.pinned,
			title: `Patch ${p.number}${p.title ? ` (${p.title})` : ""}`,
		})),
	].sort((a, b) => b.date.localeCompare(a.date));

	return (
		<div className="space-y-3">
			<Card size="sm">
				<CardHeader>
					<CardTitle>News</CardTitle>
				</CardHeader>
				<CardContent>
					{news.length === 0 ? (
						<p className="text-muted-foreground text-sm">No news yet.</p>
					) : (
						<ul className="space-y-2">
							{news.map((n) => (
								<li key={n.id}>
									<Link className="group block" href={n.href}>
										<p className="truncate text-sm font-medium group-hover:underline">
											{n.title}
										</p>
										<p className="text-muted-foreground text-xs">
											{n.kind} · {fmtDate(n.date)}
											{n.pinned ? " · Pinned" : ""}
										</p>
									</Link>
								</li>
							))}
						</ul>
					)}
				</CardContent>
			</Card>
			<Card size="sm">
				<CardHeader>
					<CardTitle>
						Online{" "}
						<span className="text-muted-foreground font-mono">
							{formatNumber(data.online.total)}
						</span>
					</CardTitle>
				</CardHeader>
				<CardContent>
					{data.online.users.length === 0 ? (
						<p className="text-muted-foreground text-sm">
							Nobody is online on the web.
						</p>
					) : (
						<div className="flex flex-wrap gap-1.5">
							{data.online.users.map((u) => (
								<Link
									aria-label={u.name}
									href={profileHref(u.steamId)}
									key={u.id}
									prefetch={false}
									title={u.name}
								>
									<AuthorAvatar author={u} size="sm" />
								</Link>
							))}
						</div>
					)}
				</CardContent>
			</Card>
			<Card size="sm">
				<CardHeader>
					<CardTitle>Community</CardTitle>
				</CardHeader>
				<CardContent>
					<table className="w-full text-xs">
						<thead className="text-muted-foreground">
							<tr>
								<th className="text-left font-normal" />
								<th className="text-right font-normal">24h</th>
								<th className="text-right font-normal">Week</th>
								<th className="text-right font-normal">Month</th>
							</tr>
						</thead>
						<tbody className="font-mono tabular-nums">
							<tr>
								<td className="font-sans">Logged in</td>
								<td className="text-right">
									{formatNumber(data.stats.day.loggedIn)}
								</td>
								<td className="text-right">
									{formatNumber(data.stats.week.loggedIn)}
								</td>
								<td className="text-right">
									{formatNumber(data.stats.month.loggedIn)}
								</td>
							</tr>
							<tr>
								<td className="font-sans">New</td>
								<td className="text-right">
									{formatNumber(data.stats.day.new)}
								</td>
								<td className="text-right">
									{formatNumber(data.stats.week.new)}
								</td>
								<td className="text-right">
									{formatNumber(data.stats.month.new)}
								</td>
							</tr>
						</tbody>
					</table>
					<Link
						className="text-muted-foreground mt-2 block text-xs hover:underline"
						href="/stats"
					>
						More statistics →
					</Link>
				</CardContent>
			</Card>
		</div>
	);
}
