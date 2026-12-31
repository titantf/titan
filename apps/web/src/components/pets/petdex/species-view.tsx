import { PRIVATE_PLAYER_NAME } from "@hype/contracts/item-history";
import { playedMapName } from "@hype/contracts/map-names";
import { PET_FOODS } from "@hype/contracts/pets/care";
import {
	type PetDexSale,
	type PetDexSpeciesResponse,
	petAddedOn,
	petIsNew,
} from "@hype/contracts/pets/dex";
import {
	PETDEX_PATH,
	petDexNumber,
	petPagePath,
} from "@hype/contracts/pets/picture";
import {
	EGG_SPECIES,
	type PetSpecies,
	petSkins,
} from "@hype/contracts/pets/species";
import { strayHome } from "@hype/contracts/pets/strays";
import { Badge } from "@hype/ui/components/badge";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { docsUrl } from "@/components/core/docs-link";
import { Num } from "@/components/core/num";
import { PlayerName } from "@/components/flair/player-name";
import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { QualityDot } from "@/components/items/item-image";
import { HowToGetList } from "@/components/items/ways/how-to-get-list";
import { PlayerPicture } from "@/components/player/player-picture";
import { BackLink } from "@/components/site/back-link";
import { PlayerLink } from "@/components/social/profile-hover";
import { formatDayUtc, formatNumber } from "@/lib/format";

import { DEX_RARITIES } from "./dex-list";
import { OwnCopies } from "./own-copies";
import { SpeciesStage } from "./species-stage";
import { speciesWays } from "./species-ways";

function Fact({ children, label }: { children: ReactNode; label: ReactNode }) {
	return (
		<div className="flex items-center justify-between gap-3 py-2 text-sm">
			<dt className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
				{label}
			</dt>
			<dd className="min-w-0 text-right font-medium tabular-nums">
				{children}
			</dd>
		</div>
	);
}

const NOT_LOADED = (
	<p className="mt-3 text-muted-foreground text-sm">
		The numbers did not load. Try again in a moment.
	</p>
);

/** Who had the first one; a player who hides their profile has no name here. */
function FirstFound({ first }: Pick<PetDexSpeciesResponse, "first">) {
	if (!first) {
		return <Fact label="First found by">Nobody yet</Fact>;
	}
	return (
		<>
			<Fact label="First found by">
				{first.player ? (
					// Only the name: a title and badges need more room than this line has.
					<span className="flex justify-end">
						<PlayerLink
							className="flex min-w-0 items-center gap-2 hover:underline"
							steamId={first.player.steamId}
						>
							<PlayerPicture className="size-6" player={first.player} />
							<PlayerName
								className="min-w-0 truncate"
								flair={first.player.flair}
								nameColor={first.player.nameColor}
								steamId={first.player.steamId}
								title={null}
							>
								{first.player.name}
							</PlayerName>
						</PlayerLink>
					</span>
				) : (
					PRIVATE_PLAYER_NAME
				)}
			</Fact>
			<Fact label="First found on">{formatDayUtc(first.at)}</Fact>
		</>
	);
}

function NumbersPanel({ numbers }: { numbers: PetDexSpeciesResponse | null }) {
	const counts = new Map(
		numbers?.rarities.map(({ count, rarity }) => [rarity, count])
	);
	return (
		<section aria-labelledby="species-numbers" className={PANEL}>
			<h2 className={PANEL_TITLE} id="species-numbers">
				How many there are
			</h2>
			{numbers?.computedAt ? (
				<>
					<dl className="mt-3 divide-y divide-border">
						<Fact label="Pets">
							<Num value={numbers.exist} />
						</Fact>
						<Fact label="Players who own one">
							<Num value={numbers.owners} />
						</Fact>
						<FirstFound first={numbers.first} />
						{DEX_RARITIES.map((rarity) => (
							<Fact
								key={rarity}
								label={
									<>
										<QualityDot quality={rarity} />
										{rarity}
									</>
								}
							>
								<Num value={counts.get(rarity) ?? 0} />
							</Fact>
						))}
					</dl>
					<p className="mt-3 text-muted-foreground text-xs">
						In inventories, on the Market, on expeditions and in stadiums.
						Counted every hour.
					</p>
				</>
			) : (
				NOT_LOADED
			)}
		</section>
	);
}

function SaleRow({ itemId, listed, lowest, rarity }: PetDexSale) {
	return (
		<li>
			<Link
				className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-sm transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href={`/market/${itemId}` as Route}
			>
				<span className="flex items-center gap-1.5">
					<QualityDot quality={rarity} />
					{rarity}
					<span className="text-muted-foreground tabular-nums">
						{formatNumber(listed)} for sale
					</span>
				</span>
				<span className="flex items-center gap-1 font-medium">
					<span className="font-normal text-muted-foreground">from</span>
					<CurrencyAmount amount={lowest} currency="credits" />
				</span>
			</Link>
		</li>
	);
}

function SalePanel({ numbers }: { numbers: PetDexSpeciesResponse | null }) {
	let body = NOT_LOADED;
	if (numbers?.forSale.length === 0) {
		body = (
			<p className="mt-3 text-muted-foreground text-sm">
				None for sale right now.
			</p>
		);
	} else if (numbers) {
		body = (
			<ul className="mt-2 divide-y divide-border">
				{numbers.forSale.map((sale) => (
					<SaleRow key={sale.itemId} {...sale} />
				))}
			</ul>
		);
	}
	return (
		<section aria-labelledby="species-sale" className={PANEL}>
			<h2 className={PANEL_TITLE} id="species-sale">
				On the Market
			</h2>
			{body}
		</section>
	);
}

/** Where it turns up without an owner (#3610), and where it did last. */
function StrayPanel({
	numbers,
	species,
}: {
	numbers: PetDexSpeciesResponse | null;
	species: PetSpecies;
}) {
	const home = strayHome(species.id);
	return (
		<section aria-labelledby="species-stray" className={PANEL}>
			<h2 className={PANEL_TITLE} id="species-stray">
				Seen as a stray
			</h2>
			<p className="mt-3 text-muted-foreground text-sm">
				{home ? `Turns up only on ${home}.` : "Turns up on any map."} Feed it to
				win it over.
			</p>
			{numbers && numbers.seen.length > 0 ? (
				<dl className="mt-2 divide-y divide-border">
					{numbers.seen.map(({ at, map }) => (
						<Fact key={at} label={formatDayUtc(at)}>
							{playedMapName(map)}
						</Fact>
					))}
				</dl>
			) : null}
			{numbers?.seen.length === 0 ? (
				<p className="mt-2 text-sm">Nobody has seen one yet.</p>
			) : null}
			{numbers === null ? NOT_LOADED : null}
		</section>
	);
}

/** To the species before and after this one. */
function Neighbours({ species }: { species: PetSpecies }) {
	const at = EGG_SPECIES.indexOf(species);
	const before = at > 0 ? EGG_SPECIES[at - 1] : undefined;
	const after = EGG_SPECIES[at + 1];
	const link =
		"flex min-w-0 items-center gap-1.5 rounded-lg bg-card px-3 py-2.5 text-sm transition hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
	return (
		<nav aria-label="Other pets" className="flex justify-between gap-3">
			{before ? (
				<Link
					className={link}
					href={petPagePath(before) as Route}
					prefetch={false}
				>
					<ChevronLeftIcon aria-hidden="true" className="size-4 shrink-0" />
					<span className="truncate">{before.name}</span>
				</Link>
			) : (
				<span />
			)}
			{after ? (
				<Link
					className={link}
					href={petPagePath(after) as Route}
					prefetch={false}
				>
					<span className="truncate">{after.name}</span>
					<ChevronRightIcon aria-hidden="true" className="size-4 shrink-0" />
				</Link>
			) : null}
		</nav>
	);
}

/**
 * The page of one species (#3608): its 3D model in every look it can have, how
 * to get it, how many there are, what is for sale and the viewer's own ones.
 */
export function SpeciesView({
	numbers,
	species,
}: {
	/** Null when the API did not answer: the rest of the page still shows. */
	numbers: PetDexSpeciesResponse | null;
	species: PetSpecies;
}) {
	const { colourable, favourite, id, name, size } = species;
	const added = petAddedOn(id);
	const skins = petSkins(species);
	return (
		<article className="space-y-6">
			<BackLink href={PETDEX_PATH}>Petdex</BackLink>
			<div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
				<SpeciesStage
					colourable={colourable}
					id={id}
					key={id}
					name={name}
					size={size}
					skins={skins}
				/>
				<div className="@container min-w-0 space-y-4">
					<div className="space-y-2">
						<div className="flex flex-wrap items-center gap-2">
							<Badge className="font-mono" variant="outline">
								{petDexNumber(id)}
							</Badge>
							{petIsNew(id) ? <Badge>New</Badge> : null}
						</div>
						<h1 className="wrap-anywhere text-balance font-display font-extrabold text-[clamp(1.75rem,9.5cqi,2.5rem)] uppercase leading-[0.95]">
							{name}
						</h1>
					</div>
					<dl className="divide-y divide-border">
						{added ? <Fact label="Added">{formatDayUtc(added)}</Fact> : null}
						<Fact label="Favourite food">{PET_FOODS[favourite].name}</Fact>
						<Fact label="Size">
							{size.min}% to {size.max}%
						</Fact>
						<Fact label="Skins">{skins.length}</Fact>
						<Fact label="Can have a colour">{colourable ? "Yes" : "No"}</Fact>
					</dl>
					<Link
						className="relative inline-block text-muted-foreground text-xs underline underline-offset-2 after:absolute after:-inset-3 hover:text-foreground"
						href={docsUrl("economy/pets") as Route}
					>
						How pets work
					</Link>
				</div>
			</div>
			<OwnCopies name={name} />
			<div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
				<section aria-labelledby="species-ways" className={PANEL}>
					<h2 className={PANEL_TITLE} id="species-ways">
						How to get it
					</h2>
					<HowToGetList name={name} status="now" ways={speciesWays(species)} />
					<p className="mt-3 text-muted-foreground text-xs">
						The chance is for this species when you hatch the egg. Its rarity is
						rolled separately.
					</p>
				</section>
				<div className="space-y-4">
					<SalePanel numbers={numbers} />
					<NumbersPanel numbers={numbers} />
					<StrayPanel numbers={numbers} species={species} />
				</div>
			</div>
			<Neighbours species={species} />
		</article>
	);
}
