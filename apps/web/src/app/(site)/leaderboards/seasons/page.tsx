import type {
	MySeasonResponse,
	SeasonCountriesResponse,
	SeasonLeaderboardResponse,
	SeasonsResponse,
} from "@hype/contracts/progression";
import { Badge } from "@hype/ui/components/badge";
import type { Metadata } from "next";

import {
	ScopeSwitch,
	SeasonLevelCard,
	SeasonPicker,
	SeasonTable,
} from "@/components/progression/seasons";
import { PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { SignInPrompt } from "@/components/social/sign-in-prompt";
import { apiGetOrNull, apiGetPublic, apiGetPublicOrNull } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Monthly seasons: season XP from every XP you earn, season levels, the top 100 and past seasons' final standings.",
	title: "Seasons",
};

const ISO2_RE = /^[A-Za-z]{2}$/u;
const NUMBER_RE = /^\d{1,6}$/u;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SeasonsPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const query = await searchParams;
	const overview = await apiGetPublic<SeasonsResponse>(
		"/api/progression/seasons"
	);
	const { current } = overview;
	if (!current) {
		return (
			<>
				<PageHeader
					description="Season XP, season levels and season leaderboards."
					title="Seasons"
				/>
				<p className="rounded-xl border border-dashed px-4 py-10 text-center text-muted-foreground text-sm">
					No season is running right now.
				</p>
			</>
		);
	}
	const requested = one(query.season);
	const season =
		(requested && NUMBER_RE.test(requested)
			? overview.items.find((s) => s.number === Number(requested))
			: undefined) ?? current;
	const rawCountry = one(query.country);
	const country =
		rawCountry && ISO2_RE.test(rawCountry) ? rawCountry.toUpperCase() : null;

	const me = await getMe();
	const [board, countries, mine] = await Promise.all([
		apiGetPublicOrNull<SeasonLeaderboardResponse>(
			`/api/progression/seasons/${season.number}/leaderboard`,
			country ? { country } : {}
		),
		apiGetPublicOrNull<SeasonCountriesResponse>(
			`/api/progression/seasons/${season.number}/countries`
		),
		me
			? apiGetOrNull<MySeasonResponse>("/api/progression/seasons/me", {
					season: season.number,
				})
			: null,
	]);
	const frozen = season.status === "frozen";
	const countryItems = countries?.items ?? [];
	const myCountry = mine?.standing?.country?.code ?? null;
	const defaultCountry =
		myCountry && countryItems.some((c) => c.code === myCountry)
			? myCountry
			: null;

	return (
		<>
			<PageHeader
				actions={
					<SeasonPicker seasons={overview.items} value={season.number} />
				}
				badge={
					<Badge variant={frozen ? "secondary" : "default"}>
						{frozen ? "Final standings" : "Live"}
					</Badge>
				}
				description={
					frozen ? (
						<>
							Ran {formatDate(season.startsAt)} to {formatDate(season.endsAt)}.
							Standings and badges are final.
						</>
					) : (
						<span title={formatDate(season.endsAt)}>
							Ends <RelativeTime date={season.endsAt} /> (
							{formatDate(season.endsAt)}). Every XP you earn also counts for
							the season.
						</span>
					)
				}
				title={season.name}
			/>
			<div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
				<aside className="space-y-3">
					{me ? (
						<SeasonLevelCard
							frozen={frozen}
							standing={mine?.standing ?? null}
						/>
					) : (
						<SignInPrompt action="see your season level and rank" />
					)}
					<p className="text-muted-foreground text-xs">
						Levels: level n needs 1,000 + 250 x (n - 1) XP to reach the next
						one. Season end badges: top 1, top 10, top 100 and levels 5, 15, 30
						and 50.
					</p>
				</aside>
				<section aria-label="Season leaderboard" className="min-w-0 space-y-3">
					<ScopeSwitch
						countries={countryItems}
						country={country}
						defaultCountry={defaultCountry}
					/>
					<SeasonTable
						country={country !== null}
						highlight={me?.user.steamId ?? null}
						rows={board?.items ?? []}
					/>
				</section>
			</div>
		</>
	);
}
