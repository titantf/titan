import type { Route } from "next";
import Link from "next/link";
import "@/servers-list.css";

/**
 * The stage's card when the page shows no server although that does not mean
 * every server is down: none in this region, or nobody knows because the
 * status check stopped. All down: `StartServerPanel` (play-panel.tsx).
 */
export function NoServerPanel({
	title,
	text,
	link,
}: {
	title: string;
	text: string;
	link?: { href: Route; label: string };
}) {
	return (
		<section aria-label={title} className="lobby-panel">
			<h2 className="font-display font-extrabold text-3xl uppercase leading-none">
				{title}
			</h2>
			<p className="mt-2 text-sm leading-relaxed opacity-90">{text}</p>
			{link ? (
				<Link
					className="lobby-secondary mt-4 w-full justify-center"
					href={link.href}
				>
					{link.label}
				</Link>
			) : null}
		</section>
	);
}
