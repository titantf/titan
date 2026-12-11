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

import { DownloadPreview } from "./download-preview";
import type { Download } from "./types";

/**
 * One download on /downloads: pack icon, name, links, and for a download
 * with a picture or install steps (a spray), those too, across both columns.
 */
export function DownloadCard({ item }: { item: Download }) {
	const wide = Boolean(item.preview || item.install);
	return (
		<Card
			className={cn("flex-row gap-4 px-3", wide && "md:col-span-2")}
			size="sm"
		>
			<PackIcon
				className="size-14 sm:size-16"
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
				{wide ? (
					<CardContent className="flex flex-col gap-4 px-0 sm:flex-row sm:items-start">
						{item.preview ? (
							<DownloadPreview name={item.name} preview={item.preview} />
						) : null}
						{item.install ? (
							<div className="min-w-0 space-y-1.5">
								<h3 className="text-sm font-medium">How to install</h3>
								<ol className="text-muted-foreground list-decimal space-y-1 pl-5 text-sm">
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
		</Card>
	);
}
