"use client";

import type {
	SeasonCountry,
	SeasonDto,
	SeasonLeaderboardRow,
	SeasonStandingDto,
} from "@hype/contracts/progression";
import { Progress } from "@hype/ui/components/progress";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { SimpleSelect } from "@/components/admin/simple-select";
import { LevelNum, Num } from "@/components/core/num";
import { type Column, DataTable } from "@/components/stats/data-table";
import { flagEmoji } from "@/components/stats/format";
import { PlayerCell } from "@/components/stats/player-cell";

/** Change the `?season=` / `?country=` query of the page (server-rendered board). */
function useQueryNav() {
	const router = useRouter();
	const pathname = usePathname();
	const params = useSearchParams();
	return (changes: Record<string, string | null>) => {
		const q = new URLSearchParams(params);
		for (const [key, value] of Object.entries(changes)) {
			if (value === null) {
				q.delete(key);
			} else {
				q.set(key, value);
			}
		}
		const qs = q.toString();
		router.push((qs ? `${pathname}?${qs}` : pathname) as Route);
	};
}

/** Past seasons selector (newest first). */
export function SeasonPicker({
	seasons,
	value,
}: {
	seasons: SeasonDto[];
	value: number;
}) {
	const go = useQueryNav();
	const latest = seasons[0]?.number;
	return (
		<SimpleSelect
			aria-label="Season"
			className="w-44"
			onChange={(v) =>
				go({ country: null, season: Number(v) === latest ? null : v })
			}
			options={seasons.map((s) => ({
				label: s.status === "active" ? `${s.name} (live)` : s.name,
				value: String(s.number),
			}))}
			size="sm"
			value={String(value)}
		/>
	);
}

/** Global / country switch of the board. */
export function ScopeSwitch({
	countries,
	country,
	defaultCountry,
}: {
	countries: (SeasonCountry & { players: number })[];
	country: string | null;
	/** The viewer's country when it has players, else the biggest one. */
	defaultCountry: string | null;
}) {
	const go = useQueryNav();
	const fallback = defaultCountry ?? countries[0]?.code ?? null;
	return (
		<div className="flex flex-wrap items-center gap-2">
			<ToggleGroup
				aria-label="Leaderboard scope"
				onValueChange={(next) => {
					const [v] = next;
					if (!v) {
						return;
					}
					if (v === "global") {
						go({ country: null });
					} else if (fallback) {
						go({ country: country ?? fallback });
					}
				}}
				size="sm"
				value={[country ? "country" : "global"]}
				variant="outline"
			>
				<ToggleGroupItem value="global">Global</ToggleGroupItem>
				<ToggleGroupItem disabled={!fallback} value="country">
					Country
				</ToggleGroupItem>
			</ToggleGroup>
			{country ? (
				<SimpleSelect
					aria-label="Country"
					className="w-48"
					onChange={(v) => go({ country: v })}
					options={countries.map((c) => ({
						label: `${flagEmoji(c.code)} ${c.name}`,
						value: c.code,
					}))}
					size="sm"
					value={country}
				/>
			) : null}
		</div>
	);
}

/** The viewer's season level with its progress bar and rank. */
export function SeasonLevelCard({
	standing,
	frozen,
}: {
	standing: SeasonStandingDto | null;
	frozen: boolean;
}) {
	const level = standing?.level ?? 1;
	const into = standing?.xpIntoLevel ?? 0;
	const need = standing?.xpForNextLevel ?? 1000;
	return (
		<div className="space-y-3 rounded-xl border p-4">
			<div className="flex items-baseline justify-between gap-3">
				<div>
					<p className="text-muted-foreground text-xs">
						{frozen ? "Your final season level" : "Your season level"}
					</p>
					<p className="font-semibold text-3xl tabular-nums tracking-tight">
						<LevelNum value={level} />
					</p>
				</div>
				<div className="text-right">
					<p className="text-muted-foreground text-xs">Season XP</p>
					<p className="font-mono text-lg tabular-nums">
						<Num value={standing?.xp ?? 0} />
					</p>
				</div>
			</div>
			<Progress
				aria-label={`Progress to level ${level + 1}`}
				value={Math.min(100, (into / need) * 100)}
			/>
			<div className="flex flex-wrap justify-between gap-2 text-muted-foreground text-xs">
				<span className="tabular-nums">
					<Num value={into} /> / <Num value={need} /> XP to level {level + 1}
				</span>
				<span className="tabular-nums">
					{standing ? (
						<>
							Rank #<Num value={standing.rank} />
							{standing.country && standing.countryRank ? (
								<>
									{" "}
									· #<Num value={standing.countryRank} /> in{" "}
									{standing.country.name}
								</>
							) : null}
						</>
					) : (
						"Not ranked yet: earn XP in game to join"
					)}
				</span>
			</div>
		</div>
	);
}

/** Top 100 of a season (global or one country). */
export function SeasonTable({
	rows,
	highlight,
	country,
}: {
	rows: SeasonLeaderboardRow[];
	/** The viewer's SteamID64 (row highlighted). */
	highlight: string | null;
	country: boolean;
}) {
	const columns: Column<SeasonLeaderboardRow>[] = [
		{
			align: "right",
			cell: (r) => (
				<span className="font-mono text-muted-foreground tabular-nums">
					{r.rank}
				</span>
			),
			className: "w-10",
			header: "#",
			id: "rank",
			sort: (r) => r.rank,
		},
		{
			cell: (r) => <PlayerCell player={r.player} />,
			className: "max-w-56",
			header: "Name",
			id: "name",
			sort: (r) => r.player.name.toLowerCase(),
		},
		...(country
			? []
			: [
					{
						cell: (r: SeasonLeaderboardRow) =>
							r.country ? (
								<span className="inline-flex items-center gap-1.5">
									<span aria-hidden>{flagEmoji(r.country.code)}</span>
									<span className="truncate">{r.country.name}</span>
								</span>
							) : (
								<span className="text-muted-foreground">-</span>
							),
						header: "Country",
						id: "country",
						sort: (r: SeasonLeaderboardRow) => r.country?.name ?? "",
					},
				]),
		{
			align: "right",
			cell: (r) => (
				<span className="tabular-nums">
					<LevelNum value={r.level} />
				</span>
			),
			header: "Level",
			id: "level",
			sort: (r) => r.level,
		},
		{
			align: "right",
			cell: (r) => (
				<span className="font-mono tabular-nums">
					<Num value={r.xp} />
				</span>
			),
			header: "Season XP",
			id: "xp",
			sort: (r) => r.xp,
		},
	];
	return (
		<DataTable
			caption="Season leaderboard"
			columns={columns}
			defaultSort={{ id: "rank" }}
			empty="No season XP yet. Play on any server to get on the board."
			pageSize={100}
			rowClassName={(r) =>
				r.player.steamId === highlight ? "bg-muted/60" : undefined
			}
			rowKey={(r) => r.player.steamId}
			rows={rows}
		/>
	);
}
