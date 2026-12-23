"use client";

import type { TicketAttachment } from "@hype/contracts/support";
import { FileIcon } from "lucide-react";

import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { formatBytes } from "@/lib/format";

const isPicture = (file: TicketAttachment) =>
	file.contentType.startsWith("image/");

const fileOf = ({ name, size, url }: TicketAttachment) => ({
	href: url,
	name,
	size,
});

/** Files sent with a ticket: pictures as thumbnails, the rest as downloads. */
export function TicketFiles({ files }: { files: TicketAttachment[] }) {
	if (files.length === 0) {
		return null;
	}
	return (
		<ul aria-label="Attached files" className="flex flex-wrap gap-2">
			{files.map((file) => (
				<li className="max-w-full" key={file.id}>
					{isPicture(file) ? (
						<a
							className="block overflow-hidden rounded-lg bg-tint"
							href={file.url}
							rel="noopener"
							target="_blank"
							title={file.name}
						>
							{/* biome-ignore lint/performance/noImgElement: private file behind the session, no image service */}
							<img
								alt={file.name}
								className="size-32 object-cover"
								height={128}
								loading="lazy"
								src={file.url}
								width={128}
							/>
						</a>
					) : (
						<>
							<a
								className="flex min-h-10 items-center gap-2 rounded-lg bg-tint px-3 py-2 text-sm hover:bg-tint-strong"
								download={file.name}
								href={file.url}
								onClick={fileClick(fileOf(file))}
							>
								<FileIcon className="size-4 shrink-0 text-muted-foreground" />
								<span className="min-w-0 truncate">{file.name}</span>
								<span className="shrink-0 text-muted-foreground text-xs">
									{formatBytes(file.size)}
								</span>
							</a>
							<DownloadStatus className="mt-1" file={fileOf(file)} />
						</>
					)}
				</li>
			))}
		</ul>
	);
}
