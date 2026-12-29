import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";

import type { CasinoLeaderboardRow } from "@/components/casino/types";
import { UserChip } from "@/components/casino/user-chip";
import { Num } from "@/components/core/num";

type RecordKey = Exclude<keyof CasinoLeaderboardRow, "rank" | "score" | "user">;

/** What the table tells about each player; `tone` colours it above zero. */
const RECORDS: readonly { key: RecordKey; label: string; tone?: string }[] = [
	{ key: "wins", label: "Wins" },
	{ key: "coinflipWins", label: "Coinflip wins", tone: "text-success" },
	{
		key: "coinflipLosses",
		label: "Coinflip losses",
		tone: "text-destructive",
	},
	{ key: "jackpotWins", label: "Jackpot wins", tone: "text-success" },
	{ key: "safesOpened", label: "Safes opened" },
	{ key: "lotteriesWon", label: "Lotteries won" },
];

/** A column that needs a wide table; a narrow one has it under the name. */
const WIDE = "hidden @3xl:table-cell";

/**
 * The top arcade players. On a phone the six numbers stand under the name,
 * where they fit, because as columns they were past the edge of the screen.
 */
export function ArcadeLeaders({ rows }: { rows: CasinoLeaderboardRow[] }) {
	return (
		<div className="@container">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="w-10 pl-6">#</TableHead>
						<TableHead>Name</TableHead>
						{RECORDS.map(({ key, label }) => (
							<TableHead className={cn(WIDE, "text-right last:pr-6")} key={key}>
								{label}
							</TableHead>
						))}
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((row) => (
						<TableRow key={row.user.id}>
							<TableCell className="pl-6 align-top text-muted-foreground tabular-nums @3xl:align-middle">
								{row.rank}
							</TableCell>
							<TableCell className="w-full max-w-0 whitespace-normal pr-6 @3xl:w-auto @3xl:max-w-none @3xl:whitespace-nowrap @3xl:pr-2">
								<UserChip user={row.user} />
								<p className="flex flex-wrap gap-x-3 pl-7 text-muted-foreground text-xs @3xl:hidden">
									{RECORDS.filter(({ key }) => row[key] > 0).map(
										({ key, label, tone }) => (
											<span className="whitespace-nowrap" key={key}>
												{label}{" "}
												<span
													className={cn(
														"font-medium text-foreground tabular-nums",
														tone
													)}
												>
													<Num value={row[key]} />
												</span>
											</span>
										)
									)}
								</p>
							</TableCell>
							{RECORDS.map(({ key, tone }) => (
								<TableCell
									className={cn(
										WIDE,
										"text-right tabular-nums last:pr-6",
										row[key] > 0 && tone
									)}
									key={key}
								>
									<Num value={row[key]} />
								</TableCell>
							))}
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
