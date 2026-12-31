import { opensNewTab } from "@hype/contracts/own-site";
import { ArrowRightIcon, ArrowUpRightIcon, DownloadIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

/**
 * A small download link with the download icon: the link chips of
 * /downloads and the launcher promo's "Other platforms" list. Third-party
 * sites open in a new tab; ours (titan.tf and its subdomains, such as
 * downloads.titan.tf), `steam:` links and site paths stay in this one.
 * `download` names the saved file for a file this site serves (a spray's VMT
 * or VTF), so the browser saves it instead of showing it in the tab.
 * `page` is for a link that opens a page and downloads nothing: an arrow in
 * place of the download icon. `onClick` shows how the download goes (file-download.tsx).
 */
export function DownloadChip({
	children,
	download,
	href,
	newTab = opensNewTab(href),
	onClick,
	page = false,
}: {
	children: ReactNode;
	download?: string;
	href: string;
	newTab?: boolean;
	onClick?: (event: MouseEvent<HTMLElement>) => void;
	page?: boolean;
}) {
	const PageIcon = newTab ? ArrowUpRightIcon : ArrowRightIcon;
	const Icon = page ? PageIcon : DownloadIcon;
	return (
		<a
			className="inline-flex items-center gap-1.5 rounded-md bg-tint px-2 py-1 font-medium text-xs transition-colors hover:bg-tint-strong"
			download={download}
			href={href}
			onClick={onClick}
			rel={newTab ? "noopener noreferrer" : undefined}
			target={newTab ? "_blank" : undefined}
		>
			<Icon aria-hidden="true" className="size-3.5" />
			{children}
		</a>
	);
}
