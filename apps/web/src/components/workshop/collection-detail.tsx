"use client";

import type {
	CollectionDetail,
	CollectionFeaturedResult,
} from "@hype/contracts/workshop-social";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AwardIcon, PencilIcon, TrashIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/core/confirm-button";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { Prose } from "@/components/site/prose";
import { RelativeTime } from "@/components/site/relative-time";
import { PageThread } from "@/components/social/page-thread";
import { COLLECTIONS_PAGES } from "@/config/workshop-pages";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import {
	CollectionBadges,
	CollectionCounts,
	CollectionMosaic,
} from "./collection-card";
import { CollectionItems } from "./collection-items";
import { FavouriteButton } from "./favourite-button";
import { AuthorChip } from "./shared";
import { socialErrorToast } from "./social-feedback";

const TITLE =
	"text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]";

function ShareButton() {
	const { copied, copy } = useCopied();
	return (
		<Button
			onClick={async () => {
				if (await copy(window.location.href)) {
					toast.success(
						"Link copied. Anyone with it can open this collection."
					);
				} else {
					toast.error(
						"Your browser did not allow copying. Copy the address bar."
					);
				}
			}}
			variant="outline"
		>
			<CopyCheckIcon copied={copied} />
			{copied ? "Link copied" : "Share link"}
		</Button>
	);
}

/** Edit and delete (owner), feature and take down (moderators). */
function ManageActions({
	detail,
	onChanged,
}: {
	detail: CollectionDetail;
	onChanged: () => void;
}) {
	const router = useRouter();
	const { collection, permissions } = detail;
	const base = `/api/workshop/collections/${collection.id}`;
	const leave = (to: Route) => {
		router.push(to);
		router.refresh();
	};
	const remove = useMutation({
		mutationFn: () => api.delete(base),
		onError: socialErrorToast,
		onSuccess: () => {
			toast.success("Collection deleted.");
			leave(COLLECTIONS_PAGES.mine.path);
		},
	});
	const takeDown = useMutation({
		mutationFn: (reason: string) => api.post(`${base}/takedown`, { reason }),
		onError: socialErrorToast,
		onSuccess: () => {
			toast.success("Collection taken down. Its owner was told why.");
			leave("/workshop/collections");
		},
	});
	const feature = useMutation({
		mutationFn: (featured: boolean) =>
			api.put<CollectionFeaturedResult>(`${base}/featured`, { featured }),
		onError: socialErrorToast,
		onSuccess: ({ featured }) => {
			toast.success(
				featured
					? "Featured: it now shows in the Featured row."
					: "No longer featured."
			);
			onChanged();
		},
	});
	if (
		!(permissions.canEdit || permissions.canFeature || permissions.canTakeDown)
	) {
		return null;
	}
	return (
		<div className="flex flex-wrap gap-2">
			{permissions.canEdit ? (
				<>
					<Link
						className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
						href={`/workshop/collections/${collection.id}/edit` as Route}
					>
						<PencilIcon />
						Edit
					</Link>
					<ConfirmButton
						busy={remove.isPending}
						confirmLabel="Delete collection"
						description={`The list is removed for everyone${
							collection.favouriteCount > 0
								? `, also for the ${countLabel(collection.favouriteCount, "player")} who favourited it`
								: ""
						}. The submissions in it stay in the workshop. This cannot be undone.`}
						destructive
						onConfirm={() => remove.mutate()}
						title={`Delete "${collection.title}"?`}
						variant="destructive"
					>
						<TrashIcon />
						Delete
					</ConfirmButton>
				</>
			) : null}
			{permissions.canFeature ? (
				<Button
					busy={feature.isPending}
					onClick={() => feature.mutate(!collection.featured)}
					size="sm"
					variant="outline"
				>
					<AwardIcon />
					{collection.featured ? "Stop featuring" : "Feature"}
				</Button>
			) : null}
			{permissions.canTakeDown ? (
				<ReasonDialog
					confirmLabel="Take down"
					description="The collection is removed for everyone and its owner is told the reason. The submissions in it are not touched."
					destructive
					onConfirm={(reason) => takeDown.mutateAsync(reason)}
					title={`Take down "${collection.title}"?`}
					trigger={
						<Button busy={takeDown.isPending} size="sm" variant="destructive" />
					}
				>
					<TrashIcon />
					Take down
				</ReasonDialog>
			) : null}
		</div>
	);
}

export function CollectionDetailView({
	initial,
}: {
	initial: CollectionDetail;
}) {
	const { id } = initial.collection;
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const queryKey = ["workshop", "collection", id, me?.user.id ?? null];
	const { data: detail } = useQuery({
		initialData: initial,
		queryFn: () => api.get<CollectionDetail>(`/api/workshop/collections/${id}`),
		queryKey,
		staleTime: 30_000,
	});
	const refresh = () => queryClient.invalidateQueries({ queryKey });
	const { collection } = detail;
	return (
		<div className="space-y-8">
			<header className="grid gap-5 sm:grid-cols-[176px_1fr]">
				<CollectionMosaic
					card={collection}
					className="w-40 rounded-xl sm:w-full"
					priority
				/>
				<div className="min-w-0 space-y-3">
					<CollectionBadges card={collection} />
					<h1 className={TITLE}>{collection.title}</h1>
					<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
						<AuthorChip author={collection.author} />
						<CollectionCounts card={collection} />
						<span className="text-muted-foreground text-xs">
							Updated <RelativeTime date={collection.updatedAt} />
						</span>
					</div>
					<div className="flex flex-wrap gap-2">
						<FavouriteButton
							endpoint={`/api/workshop/collections/${id}/favourite`}
							initialCount={collection.favouriteCount}
							initialFavourited={collection.myFavourite}
							onChanged={refresh}
							what={collection.title}
						/>
						<ShareButton />
					</div>
					{collection.visibility === "unlisted" ? (
						<p className="max-w-prose text-muted-foreground text-sm">
							Unlisted: only people with the link can open this collection. It
							is not shown in lists or on profiles.
						</p>
					) : null}
					<ManageActions detail={detail} onChanged={refresh} />
				</div>
			</header>
			{collection.descriptionHtml ? (
				<section aria-label="Description" className="max-w-3xl">
					<Prose html={collection.descriptionHtml} />
				</section>
			) : null}
			<section className="space-y-3">
				<div className="flex flex-wrap items-baseline justify-between gap-2">
					<h2 className="font-display font-extrabold text-2xl uppercase leading-none">
						Items
					</h2>
					{detail.permissions.canEdit && detail.items.length > 1 ? (
						<p className="text-muted-foreground text-xs">
							Use the arrows under a card to change the order. Changes save at
							once.
						</p>
					) : null}
				</div>
				<CollectionItems detail={detail} queryKey={queryKey} />
				{detail.hiddenCount > 0 ? (
					<p className="text-muted-foreground text-xs">
						{countLabel(detail.hiddenCount, "item")} not shown: the submission
						was closed or deleted.
					</p>
				) : null}
			</section>
			<PageThread id={id} type="collection" />
		</div>
	);
}
