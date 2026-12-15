import { Alert, AlertDescription } from "@hype/ui/components/alert";
import type { Metadata, Route } from "next";

import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { blogHref, patchHref } from "@/components/social/content-cards";
import { ContentDetail, RelatedCard } from "@/components/social/content-detail";
import type { PatchDetail } from "@/components/social/types";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";

interface Props {
	params: Promise<{ number: string }>;
}

const path = (n: string) =>
	`/api/social/patches/${encodeURIComponent(decodeURIComponent(n))}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const data = await apiGetOrNull<{ patch: PatchDetail }>(
		path((await params).number)
	);
	if (!data) {
		return { title: "Patch not found" };
	}
	const { patch } = data;
	return {
		description: patch.description,
		openGraph: patch.banner ? { images: [patch.banner] } : undefined,
		title: `Patch ${patch.number}${patch.title ? ` (${patch.title})` : ""}`,
	};
}

export default async function PatchPage({ params }: Props) {
	const { patch, canEdit } = await apiGetForPage<{
		patch: PatchDetail;
		canEdit: boolean;
	}>(path((await params).number));
	return (
		<PageContainer className="max-w-3xl">
			<BackLink href="/updates?type=patch">Patch notes</BackLink>
			<ContentDetail
				author={patch.author}
				banner={patch.banner}
				draftLabel="This patch note is currently not visible to the public."
				editHref={
					(canEdit
						? `/patches/${encodeURIComponent(patch.number)}/edit`
						: undefined) as Route | undefined
				}
				feedPostId={patch.feedPostId}
				html={patch.html}
				kind="patch"
				likeCount={patch.likeCount}
				liked={patch.liked}
				next={
					patch.next
						? {
								href: patchHref(patch.next.number),
								label: `Patch ${patch.next.number}`,
							}
						: null
				}
				previous={
					patch.previous
						? {
								href: patchHref(patch.previous.number),
								label: `Patch ${patch.previous.number}`,
							}
						: null
				}
				publishedAt={patch.publishedAt}
				related={
					<div className="space-y-3">
						{patch.blog ? (
							<RelatedCard
								banner={patch.blog.banner}
								href={blogHref(patch.blog.id)}
								kicker="Blog post"
								title={patch.blog.title}
							/>
						) : null}
						<Alert>
							<AlertDescription>
								Follow upcoming changes in the dev log on the forum and Discord.
							</AlertDescription>
						</Alert>
					</div>
				}
				title={`Patch ${patch.number}${patch.title ? ` (${patch.title})` : ""}`}
				viewCount={patch.viewCount}
				viewEndpoint={
					patch.visible
						? `/api/social/patches/${encodeURIComponent(patch.number)}/view`
						: undefined
				}
				visible={patch.visible}
			/>
		</PageContainer>
	);
}
