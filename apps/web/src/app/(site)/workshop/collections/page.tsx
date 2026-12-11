import type {
	CollectionList,
	FeaturedCollections,
} from "@hype/contracts/workshop-social";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { LibraryIcon, PlusIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import {
	CollectionCard,
	CollectionGrid,
	Pager,
} from "@/components/workshop/collection-card";
import { CollectionsToolbar } from "@/components/workshop/collections-toolbar";
import { FeaturedCollectionsRow } from "@/components/workshop/featured-collections";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { countLabel } from "@/lib/format";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Lists of workshop submissions put together by players: map packs, cosmetic sets and shortlists.",
	title: "Workshop collections",
};

type SearchParams = Record<string, string | string[] | undefined>;

const SORTS = ["top", "new", "favourites"];
const STEAM_ID64 = /^\d{17}$/u;
const PAGE_NUMBER = /^\d{1,5}$/u;

/** Only values the API accepts go into the query (a bad link is not an error page). */
function readQuery(params: SearchParams) {
	const text = (key: string) =>
		typeof params[key] === "string" ? (params[key] as string).trim() : "";
	const query: Record<string, string> = {};
	if (text("search")) {
		query.search = text("search").slice(0, 100);
	}
	if (SORTS.includes(text("sort"))) {
		query.sort = text("sort");
	}
	if (text("scope") === "mine") {
		query.scope = "mine";
	} else if (STEAM_ID64.test(text("by"))) {
		query.by = text("by");
	}
	if (PAGE_NUMBER.test(text("page")) && Number(text("page")) >= 1) {
		query.page = text("page");
	}
	return query;
}

const hrefWith = (query: Record<string, string>, page?: number): Route => {
	const qs = new URLSearchParams(query);
	qs.delete("page");
	if (page && page > 1) {
		qs.set("page", String(page));
	}
	const text = qs.toString();
	return `/workshop/collections${text ? `?${text}` : ""}` as Route;
};

function emptyCopy(query: Record<string, string>) {
	if (query.search) {
		return {
			description: "Try fewer or different words.",
			title: `No collection matches "${query.search}"`,
		};
	}
	if (query.scope === "mine") {
		return {
			description:
				"A collection is your own ordered list of workshop submissions. Make one, then add submissions from their pages.",
			title: "You have no collections yet",
		};
	}
	if (query.by) {
		return {
			description: "Their unlisted collections only open by link.",
			title: "This player has no public collections",
		};
	}
	return {
		description:
			"Pick submissions you like, give the list a name, and it shows up here.",
		title: "No collections yet",
	};
}

export default async function CollectionsPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>;
}) {
	const query = readQuery(await searchParams);
	const me = await getMe();
	const mine = query.scope === "mine";
	if (mine && !me) {
		return (
			<PageContainer>
				<SignInRequired
					callbackURL="/workshop/collections?scope=mine"
					description="Sign in with Steam to see and manage your collections."
				/>
			</PageContainer>
		);
	}
	// The featured row belongs to the plain first page only.
	const plain = !(query.search || query.by || mine || query.page);
	const [list, featured] = await Promise.all([
		apiGetForPage<CollectionList>("/api/workshop/collections", query, {
			callbackURL: hrefWith(query),
		}),
		plain
			? apiGetOrNull<FeaturedCollections>("/api/workshop/collections/featured")
			: Promise.resolve(null),
	]);
	const scopeLink = (label: string, active: boolean, href: Route) => (
		<Link
			aria-current={active ? "page" : undefined}
			className={cn(
				buttonVariants({ size: "sm", variant: active ? "secondary" : "ghost" })
			)}
			href={href}
		>
			{label}
		</Link>
	);
	const empty = emptyCopy(query);
	const byName = query.by ? list.items[0]?.author.name : undefined;

	return (
		<PageContainer className="max-w-7xl">
			<BackLink className="mb-4" href="/workshop">
				Workshop
			</BackLink>
			<PageHeader
				actions={
					<Link
						className={cn(buttonVariants())}
						href="/workshop/collections/new"
					>
						<PlusIcon />
						New collection
					</Link>
				}
				description={
					byName
						? `Public collections by ${byName}.`
						: "Lists of workshop submissions, put together by players."
				}
				title="Collections"
			/>
			<div className="space-y-6">
				<div className="space-y-3">
					<nav aria-label="Whose collections" className="flex gap-1">
						{scopeLink("Everyone", !mine, hrefWith({}))}
						{scopeLink("Mine", mine, hrefWith({ scope: "mine" }))}
					</nav>
					<CollectionsToolbar query={new URLSearchParams(query).toString()} />
				</div>
				{featured?.items.length ? (
					<FeaturedCollectionsRow collections={featured.items} />
				) : null}
				{list.items.length === 0 ? (
					<Empty className="rounded-xl bg-tint">
						<EmptyHeader>
							<LibraryIcon className="mx-auto size-8 text-muted-foreground" />
							<EmptyTitle>{empty.title}</EmptyTitle>
							<EmptyDescription>{empty.description}</EmptyDescription>
						</EmptyHeader>
						{query.search || query.by ? null : (
							<EmptyContent>
								<Link
									className={cn(buttonVariants({ size: "sm" }))}
									href="/workshop/collections/new"
								>
									New collection
								</Link>
							</EmptyContent>
						)}
					</Empty>
				) : (
					<CollectionGrid>
						{list.items.map((card, index) => (
							<CollectionCard
								card={card}
								key={card.id}
								priority={index < 4 && !featured?.items.length}
							/>
						))}
					</CollectionGrid>
				)}
				<div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
					<span className="tabular-nums">
						{countLabel(list.total, "collection")}
					</span>
					<Pager
						hrefFor={(page) => hrefWith(query, page)}
						page={list.page}
						pages={list.pages}
					/>
				</div>
			</div>
		</PageContainer>
	);
}
