// The frame of a page under Downloads: the back link, the picture with the
// name and buttons, screenshots and side panels. Filled in by a download's
// page (pages/pack.tsx) and a collection's (pages/collection.tsx).

import { ChevronLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

import type { Art } from "../lib/pack-art";
import type { Team } from "../lib/pack-look";
import { Logo } from "./download-item";
import { PageBody } from "./page";
import { Picture } from "./picture";

export function DownloadPanel({
	children,
	title,
}: {
	children: ReactNode;
	title: string;
}) {
	return (
		<section className="dl-panel">
			<h2>{title}</h2>
			{children}
		</section>
	);
}

/** Hero, screenshots, side panels and the files. */
export function DownloadFrame({
	actions,
	art,
	back,
	children,
	description,
	files,
	icon,
	live,
	name,
	onBack,
	team,
}: {
	actions: ReactNode;
	art: Art | null;
	/** Where the back link goes, when that is not the list. */
	back?: string;
	children: ReactNode;
	description: string;
	files?: ReactNode;
	icon?: ReactNode;
	live?: ReactNode;
	name: string;
	onBack: () => void;
	team: Team;
}) {
	const shots = art?.shots ?? [];
	return (
		<PageBody className="dl-page pt-6">
			<div data-team={team}>
				<BackLink onBack={onBack} to={back} />
				<div className="dl-hero" data-fit={art?.fit ? "" : undefined}>
					{art ? <Picture alt="" src={art.cover} /> : null}
					<div className="dl-scrim" />
					<div className="dl-hero-in">
						<Logo art={art} icon={icon} />
						<div className="dl-grow">
							<h1 className="dl-title">{name}</h1>
							<p>{description}</p>
						</div>
						<div className="dl-acts">{actions}</div>
					</div>
				</div>
				{live}
				<div
					className="dl-cols"
					data-bare={shots.length === 0 ? "" : undefined}
				>
					{shots.length > 0 ? (
						<div className="dl-shots">
							{shots.map((src, i) => (
								<Picture
									alt={`${name}, ${i + 1} of ${shots.length}`}
									key={src}
									src={src}
								/>
							))}
						</div>
					) : null}
					<div className="dl-side">{children}</div>
				</div>
				{files}
			</div>
		</PageBody>
	);
}

/** Takes the focus, so the keyboard goes on from the top of the new page. */
export function BackLink({
	onBack,
	to = "Downloads",
}: {
	onBack: () => void;
	to?: string;
}) {
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => ref.current?.focus({ preventScroll: true }), []);
	return (
		<button className="dl-back" onClick={onBack} ref={ref} type="button">
			<ChevronLeftIcon aria-hidden="true" />
			{to}
		</button>
	);
}
