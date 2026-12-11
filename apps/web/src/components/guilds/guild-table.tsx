import type { GuildSummary } from "@hype/contracts/guilds";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { Route } from "next";
import Link from "next/link";

import { formatNumber } from "@/lib/format";

import { GuildEmblem } from "./emblem";
import { GuildEst } from "./guild-est";

/** Guild leaderboard rows (server-rendered; positions come from the API). */
export function GuildTable({ items }: { items: GuildSummary[] }) {
	return (
		<div className="bg-tint overflow-x-auto rounded-xl">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="w-10 text-right">#</TableHead>
						<TableHead>Guild</TableHead>
						<TableHead className="max-sm:hidden">Est.</TableHead>
						<TableHead className="text-right">Members</TableHead>
						<TableHead className="text-right">Total XP</TableHead>
						<TableHead className="text-right">Hours played</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((g) => (
						<TableRow key={g.id}>
							<TableCell className="text-muted-foreground text-right tabular-nums">
								{g.position ?? "-"}
							</TableCell>
							<TableCell>
								<Link
									className="flex min-w-0 items-center gap-2 hover:underline"
									href={`/guilds/${encodeURIComponent(g.tag)}` as Route}
									prefetch={false}
								>
									<GuildEmblem
										className="size-7"
										color={g.color}
										emblem={g.emblem}
									/>
									<span className="text-muted-foreground text-xs font-semibold">
										[{g.tag}]
									</span>
									<span className="min-w-0">
										<span className="block truncate font-medium">{g.name}</span>
										<GuildEst
											className="text-muted-foreground block text-xs font-normal sm:hidden"
											createdAt={g.createdAt}
										/>
									</span>
								</Link>
							</TableCell>
							<TableCell className="text-muted-foreground whitespace-nowrap max-sm:hidden">
								<GuildEst createdAt={g.createdAt} short />
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{g.memberCount}/{g.memberCap}
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{formatNumber(g.score)}
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{formatNumber(g.playtimeHours)}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
