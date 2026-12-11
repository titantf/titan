import { DownloadIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A small download link with the download icon: the link chips of
 * /downloads and the launcher promo's "Other platforms" list. Links to other
 * sites open in a new tab; `steam:` links and site paths stay in this one.
 * `download` names the saved file for a file this site serves (a spray's VMT
 * or VTF), so the browser saves it instead of showing it in the tab.
 */
export function DownloadChip({
	children,
	download,
	href,
	newTab = !(href.startsWith("steam:") || href.startsWith("/")),
}: {
	children: ReactNode;
	download?: string;
	href: string;
	newTab?: boolean;
}) {
	return (
		<a
			className="bg-tint hover:bg-tint-strong inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors"
			download={download}
			href={href}
			rel="noopener noreferrer"
			target={newTab ? "_blank" : undefined}
		>
			<DownloadIcon aria-hidden="true" className="size-3.5" />
			{children}
		</a>
	);
}
