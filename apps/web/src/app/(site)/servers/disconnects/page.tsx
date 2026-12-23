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
								<TableHead className="pl-4">ID</TableHead>
								<TableHead>Date</TableHead>
								<TableHead>Server</TableHead>
								<TableHead>Map</TableHead>
								<TableHead>Player</TableHead>
								<TableHead className="pr-4">Reason</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{items.map((d) => (
								<TableRow key={String(d.id)}>
									<TableCell className="pl-4 font-mono text-xs">
										{d.id}
									</TableCell>
									<TableCell className="whitespace-nowrap text-muted-foreground text-xs">
										<RelativeTime date={d.createdAt} withTitle />
									</TableCell>
									<TableCell className="max-w-56 truncate">
										{d.hostname}
									</TableCell>
									<TableCell className="font-mono text-xs">{d.map}</TableCell>
									<TableCell>{d.name}</TableCell>
									<TableCell className="pr-4 text-muted-foreground text-xs">
										{d.reason}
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
