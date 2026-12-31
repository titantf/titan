import { playedMapName } from "@hype/contracts/map-names";
import { placedServerName } from "@hype/contracts/server-name";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { Metadata } from "next";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import type { DisconnectItem } from "@/components/servers/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"The 50 most recent player disconnects on Titan's Team Fortress 2 servers: when each player left, the server, the map and the reason the game gave for it.",
	path: "/servers/disconnects",
	title: "Disconnects",
});

export default async function DisconnectsPage() {
	const { items } = await apiGet<{ items: DisconnectItem[] }>(
		"/api/servers/disconnects"
	);
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					{ name: "Play", path: "/servers" },
					{ name: "Disconnects", path: "/servers/disconnects" },
				])}
			/>
			<BackLink href="/servers">Play</BackLink>
			<PageHeader
				description="The 50 most recent player disconnects across our servers."
				title="Disconnects"
			/>
			{items.length === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No disconnects yet</EmptyTitle>
						<EmptyDescription>
							Player leave events from the game servers show up here.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="rounded-lg bg-tint">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="pl-4">Player</TableHead>
								<TableHead className="hidden md:table-cell">Reason</TableHead>
								<TableHead className="hidden md:table-cell">Server</TableHead>
								<TableHead className="hidden lg:table-cell">Map</TableHead>
								<TableHead className="pr-4 text-right xl:pr-2">Date</TableHead>
								<TableHead className="hidden pr-4 xl:table-cell">ID</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{items.map((d) => (
								<TableRow key={String(d.id)}>
									{/* What has no column on a narrow screen is under the name. */}
									<TableCell className="max-w-40 pl-4 max-md:w-full max-md:max-w-0 lg:max-w-56">
										<span className="block truncate" title={d.name}>
											{d.name}
										</span>
										<span className="block whitespace-normal text-pretty text-muted-foreground text-xs md:hidden">
											{d.reason}
										</span>
										<span className="block whitespace-normal text-pretty text-muted-foreground text-xs md:hidden">
											{placedServerName(d.hostname)}, {playedMapName(d.map)}
										</span>
									</TableCell>
									<TableCell className="hidden min-w-40 whitespace-normal text-muted-foreground text-xs md:table-cell">
										{d.reason}
									</TableCell>
									<TableCell className="hidden max-w-40 md:table-cell lg:max-w-56">
										<span className="block truncate">
											{placedServerName(d.hostname)}
										</span>
										<span
											className="block truncate text-muted-foreground text-xs lg:hidden"
											title={d.map}
										>
											{playedMapName(d.map)}
										</span>
									</TableCell>
									<TableCell className="hidden lg:table-cell" title={d.map}>
										{playedMapName(d.map)}
									</TableCell>
									<TableCell className="pr-4 text-right text-muted-foreground text-xs max-md:align-top max-md:leading-5 xl:pr-2">
										<RelativeTime date={d.createdAt} withTitle />
									</TableCell>
									<TableCell className="hidden pr-4 text-xs tabular-nums xl:table-cell">
										{d.id}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			)}
		</PageContainer>
	);
}
