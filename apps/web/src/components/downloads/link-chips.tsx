"use client";

import { DownloadChip } from "@/components/core/download-chip";
import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { linkKind } from "@/lib/file-progress";

import type { DownloadLink } from "./types";

/**
 * A card's link chips. A chip that fetches a file (a spray's VMT, a zip)
 * shows how the download goes under the row; one that opens a page (a
 * GameBanana listing, a website) says nothing, since nothing downloads, and
 * has an arrow. "Download" on a file host keeps the download icon.
 */
export function LinkChips({ links }: { links: readonly DownloadLink[] }) {
	const files = links
		.filter(([, href, name]) => linkKind(href, { file: !!name }) !== "link")
		.map(([, href, name]) => ({ href, name }));
	return (
		<div className="flex flex-wrap gap-1.5">
			{links.map(([label, href, name]) => {
				const file = files.find((entry) => entry.href === href);
				return (
					<DownloadChip
						download={name}
						href={href}
						key={href}
						onClick={file ? fileClick(file) : undefined}
						page={!(file || label.startsWith("Download"))}
					>
						{label}
					</DownloadChip>
				);
			})}
			{files.map((file) => (
				<DownloadStatus file={file} key={file.href} />
			))}
		</div>
	);
}
