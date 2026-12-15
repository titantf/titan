import { Badge } from "@hype/ui/components/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PackIcon } from "@hype/ui/components/pack-icon";
import { cn } from "@hype/ui/lib/utils";

import { DownloadChip } from "@/components/core/download-chip";

import { DownloadArt } from "./download-art";
import type { Download } from "./types";

/**
 * One download on /downloads: a collage of its real pictures across the top
 * (or, for a spray, beside its install steps), then the pack icon, name,
 * links and install steps. A card with install steps spans both columns.
 */
export function DownloadCard({ item }: { item: Download }) {
	const layout = item.artLayout ?? "banner";
	const side = item.art && layout === "side" ? item.art : null;
	const banner = item.art && layout !== "side" ? item.art : null;
	return (
		<Card
			className={cn("gap-3 px-3", item.install && "md:col-span-2")}
			size="sm"
		>
			{banner ? (
				<DownloadArt
					art={banner}
					className={item.install ? "md:h-72" : undefined}
					layout={layout}
					name={item.name}
				/>
			) : null}
			<div className="flex gap-4">
				<PackIcon
					className="size-12 sm:size-14"
					name={item.name}
					pack={item.icon}
				/>
				<div className="flex min-w-0 flex-1 flex-col gap-3">
					<CardHeader className="px-0">
						<CardTitle className="flex flex-wrap items-center gap-2">
							{item.name}
							{item.released ? (
								<Badge variant="secondary">{item.released}</Badge>
							) : null}
						</CardTitle>
						<CardDescription>{item.description}</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-wrap gap-1.5 px-0">
						{item.links.map(([label, href, file]) => (
							<DownloadChip download={file} href={href} key={href}>
								{label}
							</DownloadChip>
						))}
					</CardContent>
					{side || item.install ? (
						<CardContent className="flex flex-col gap-4 px-0 sm:flex-row sm:items-start">
							{side ? (
								<DownloadArt art={side} layout="side" name={item.name} />
							) : null}
							{item.install ? (
								<div className="min-w-0 space-y-1.5">
									<h3 className="font-medium text-sm">How to install</h3>
									<ol className="list-decimal space-y-1 pl-5 text-muted-foreground text-sm">
										{item.install.map((step, i) => (
											// biome-ignore lint/suspicious/noArrayIndexKey: fixed steps that never reorder
											<li key={i}>{step}</li>
										))}
									</ol>
								</div>
							) : null}
						</CardContent>
					) : null}
				</div>
			</div>
		</Card>
	);
}
