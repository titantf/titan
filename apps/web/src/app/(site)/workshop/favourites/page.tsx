import type {
	CollectionList,
	FavouriteSubmissionList,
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
import { StarIcon } from "lucide-react";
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
import {
	SubmissionCard,
	SubmissionGrid,
} from "@/components/workshop/submission-card";
import { apiGetForPage } from "@/lib/api";
import { countLabel } from "@/lib/format";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "My workshop favourites" };

type SearchParams = Record<string, string | string[] | undefined>;

const PAGE_NUMBER = /^\d{1,5}$/u;

const hrefFor = (collections: boolean, page: number): Route => {
	const qs = new URLSearchParams();
	if (collections) {
		qs.set("tab", "collections");
	}
	if (page > 1) {
		qs.set("page", String(page));
	}
	const text = qs.toString();
	return `/workshop/favourites${text ? `?${text}` : ""}` as Route;
};

function Nothing({ collections }: { collections: boolean }) {
	return (
		<Empty className="rounded-xl bg-tint">
			<EmptyHeader>
				<StarIcon className="mx-auto size-8 text-muted-foreground" />
				<EmptyTitle>
					{collections ? "No favourite collections yet" : "No favourites yet"}
				</EmptyTitle>
				<EmptyDescription>
					{collections
						? "Open a collection and press Favourite. It is kept here, newest first."
						: "Press the star on a submission to keep it here, newest first."}
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Link
					className={cn(buttonVariants({ size: "sm" }))}
					href={collections ? "/workshop/collections" : "/workshop"}
				>
					{collections ? "Browse collections" : "Browse the workshop"}
				</Link>
			</EmptyContent>
		</Empty>
	);
}

export default async function WorkshopFavouritesPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>;
}) {
	const params = await searchParams;
	const collections = params.tab === "collections";
	const rawPage = typeof params.page === "string" ? params.page : "";
	const page = PAGE_NUMBER.test(rawPage) ? Math.max(1, Number(rawPage)) : 1;
	const me = await getMe();
	if (!me) {
		return (
			<PageContainer>
				<SignInRequired
					callbackURL={hrefFor(collections, page)}
					description="Sign in with Steam to see the submissions and collections you favourited."
				/>
			</PageContainer>
		);
	}
	const options = { callbackURL: hrefFor(collections, page) };
	const [submissionList, collectionList] = await Promise.all([
		collections
			? null
			: apiGetForPage<FavouriteSubmissionList>(
					"/api/workshop/favourites/submissions",
					{ page },
					options
				),
		collections
			? apiGetForPage<CollectionList>(
					"/api/workshop/favourites/collections",
					{ page },
					options
				)
			: null,
	]);
	const list = submissionList ?? collectionList;
	const tab = (label: string, active: boolean, href: Route) => (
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
	return (
		<PageContainer className="max-w-7xl">
			<BackLink className="mb-4" href="/workshop">
				Workshop
			</BackLink>
			<PageHeader
				description="What you starred in the workshop, newest first. Only you see this list."
				title="My favourites"
			/>
			<div className="space-y-4">
				<nav aria-label="Kind of favourite" className="flex gap-1">
					{tab("Submissions", !collections, hrefFor(false, 1))}
					{tab("Collections", collections, hrefFor(true, 1))}
				</nav>
				{list?.total === 0 ? <Nothing collections={collections} /> : null}
				{submissionList?.items.length ? (
					<SubmissionGrid>
						{submissionList.items.map((item, index) => (
							<SubmissionCard item={item} key={item.id} priority={index < 4} />
						))}
					</SubmissionGrid>
				) : null}
				{collectionList?.items.length ? (
					<CollectionGrid>
						{collectionList.items.map((card, index) => (
							<CollectionCard card={card} key={card.id} priority={index < 4} />
						))}
					</CollectionGrid>
				) : null}
				{list ? (
					<div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
						<span className="tabular-nums">
							{countLabel(list.total, "favourite")}
						</span>
						<Pager
							hrefFor={(target) => hrefFor(collections, target)}
							page={list.page}
							pages={list.pages}
						/>
					</div>
				) : null}
			</div>
		</PageContainer>
	);
}
