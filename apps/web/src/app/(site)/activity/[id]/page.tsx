import { plainPlayerName } from "@hype/contracts/colour-codes";
import { htmlToPlainText } from "@hype/contracts/html-text";
import { cn } from "@hype/ui/lib/utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { PostDetail } from "@/components/social/post-detail";
import { hasInsights } from "@/components/social/post-view";
import type { FeedPost, PostDetailResponse } from "@/components/social/types";
import { apiGetOrNull } from "@/lib/api";
import { redirectLegacyId } from "@/lib/legacy-links";
import { redirectReply } from "@/lib/reply-page";
import { describe, pageMetadata } from "@/lib/seo";
import { postTitle, socialPostingNode } from "@/lib/seo-schema-social";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

interface Props {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ edit?: string; source?: string }>;
}

async function load(id: string) {
	if (!OBJECT_ID_RE.test(id)) {
		return null;
	}
	return apiGetOrNull<PostDetailResponse>(`/api/social/posts/${id}`);
}

/** The rendered text: no Markdown marks, legacy escapes or spoiler content. */
const postText = (post: FeedPost) =>
	htmlToPlainText(post.html) || post.news?.excerpt || post.event?.title || "";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const data = await load((await params).id);
	if (!data) {
		return { title: "Post not found" };
	}
	const { post } = data;
	const name = plainPlayerName(post.author?.name);
	const title = name ? `${name}'s Post` : "Post";
	const text = describe(postText(post));
	// The default share card: an avatar is too small for a large card.
	return pageMetadata({
		description: text || `${title} on titan.tf.`,
		// A removed post staff still open, or one for guild members only.
		noindex: post.deleted !== 0 || Boolean(post.guild?.only),
		path: `/activity/${(await params).id}`,
		title,
		type: "article",
	});
}

/** Legacy posts.php / load_post.php: single post, edit (?edit=1) and view source (?source=1). */
export default async function PostPage({ params, searchParams }: Props) {
	const { id } = await params;
	await redirectLegacyId("post", id, (to) => `/activity/${to}`);
	const { edit, source } = await searchParams;
	const data = await load(id);
	if (!data) {
		await redirectReply(id);
		notFound();
	}
	let mode: "view" | "edit" | "source" = "view";
	if (edit && data.post.canEdit) {
		mode = "edit";
	} else if (source) {
		mode = "source";
	}
	const path = `/activity/${data.post.id}`;
	const posting =
		data.post.deleted === 0 && !data.post.guild?.only
			? socialPostingNode(data.post, postText(data.post), path)
			: null;
	const crumbs = breadcrumbList([
		{ name: "Activity", path: "/activity" },
		{ name: postTitle(data.post), path },
	]);
	// The Insights column (#1156) needs the wide page; readers without it
	// get one centred reading column, not a post stuck to the left of a
	// wide empty page (#1221).
	const insights = hasInsights(data, mode);
	return (
		<PageContainer
			// Its rows reach out by their own side padding: the post, the comments
			// and the reply box share one edge (post-inset.ts).
			className={cn(
				"[--post-bleed:1rem]",
				insights ? "max-w-5xl" : "max-w-3xl"
			)}
		>
			<JsonLd data={posting ? [posting, crumbs] : [crumbs]} />
			<h1 className="sr-only">
				{data.post.author
					? `Post by ${plainPlayerName(data.post.author.name)}`
					: "Post"}
			</h1>
			<BackLink href="/activity">Feed</BackLink>
			<PostDetail data={data} mode={mode} />
		</PageContainer>
	);
}
