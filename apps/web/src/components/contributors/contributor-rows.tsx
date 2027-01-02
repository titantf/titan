import {
	type Contributor,
	type ContributorWork,
	githubProfile,
	type Maker,
	makersByWork,
	type Source,
	sourceLinks,
} from "@hype/contracts/contributors";
import { linkTargetProps } from "@hype/contracts/own-site";
import type { PlayerCard } from "@hype/contracts/social";
import type { Route } from "next";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { UserChip } from "@/components/core/user-chip";

const LINK = "text-foreground underline underline-offset-4";

export function OutLink({
	children,
	href,
}: {
	children: ReactNode;
	href: string;
}) {
	return (
		<a className={LINK} href={href} {...linkTargetProps(href)}>
			{children}
		</a>
	);
}

/** The places that show the work: pull requests, issues and commits. */
function Sources({ sources }: { sources: readonly Source[] }) {
	return (
		<span className="text-muted-foreground text-xs tabular-nums">
			{sourceLinks(sources).map(({ href, label }, index) => (
				<Fragment key={href}>
					{index > 0 ? ", " : null}
					<a
						className="underline-offset-4 hover:text-foreground hover:underline"
						href={href}
						{...linkTargetProps(href)}
					>
						{label}
					</a>
				</Fragment>
			))}
		</span>
	);
}

function WorkLine({ area, sources, updates, what }: ContributorWork) {
	return (
		<li>
			<p>
				<span className="font-semibold">{area}:</span> {what}{" "}
				<Sources sources={sources} />
			</p>
			{updates ? (
				<p className="text-muted-foreground">
					In the update{updates.length > 1 ? "s" : ""}{" "}
					{updates.map(({ slug, title }, index) => (
						<Fragment key={slug}>
							{index > 0 ? ", " : null}
							<Link className={LINK} href={`/updates/${slug}` as Route}>
								{title}
							</Link>
						</Fragment>
					))}
				</p>
			) : null}
		</li>
	);
}

/** One person: who, their GitHub and Titan profiles, and what they did. */
export function ContributorRow({
	person,
	player,
}: {
	person: Contributor;
	/** Only when they show their GitHub link on their Titan profile. */
	player?: PlayerCard;
}) {
	return (
		<section
			aria-labelledby={person.github}
			className="grid gap-x-8 gap-y-3 py-6 md:grid-cols-[13rem_minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)]"
		>
			<div className="min-w-0 space-y-2">
				<h2
					className="scroll-mt-24 break-words font-bold font-display text-lg"
					id={person.github}
				>
					{person.name}
				</h2>
				{player ? (
					<UserChip className="max-w-full flex-wrap" user={player} />
				) : null}
				<p className="text-muted-foreground text-sm">
					<OutLink href={githubProfile(person)}>{person.github}</OutLink> on
					GitHub
				</p>
			</div>
			<ul className="max-w-prose space-y-3 text-sm">
				{person.work.map((work) => (
					<WorkLine key={work.what} {...work} />
				))}
			</ul>
		</section>
	);
}

function MakerName({ href, name }: Pick<Maker, "href" | "name">) {
	return href ? <OutLink href={href}>{name}</OutLink> : <span>{name}</span>;
}

/** The art, maps and sounds, each with everybody who made it. */
export function MakerList() {
	return (
		<ul className="max-w-prose space-y-3 text-sm">
			{makersByWork().map(({ makers, sources, what }) => (
				<li key={what}>
					<p>
						<span className="font-semibold">{what}:</span>{" "}
						{makers.map(({ href, name }, index) => (
							<Fragment key={name}>
								{index > 0 ? ", " : null}
								<MakerName href={href} name={name} />
							</Fragment>
						))}{" "}
						<Sources sources={sources} />
					</p>
				</li>
			))}
		</ul>
	);
}
