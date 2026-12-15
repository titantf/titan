import { htmlToPlainText } from "@hype/contracts/html-text";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ComposerRoot } from "@/components/composer/composer-root";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { PostDetail } from "@/components/social/post-detail";
import type { PostDetailResponse } from "@/components/social/types";
import { apiGetOrNull } from "@/lib/api";
import { redirectLegacyId } from "@/lib/legacy-links";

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

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const data = await load((await params).id);
	if (!data) {
		return { title: "Post not found" };
	}
	const { post } = data;
	const name = post.author?.name;
	return {
		// the rendered text: no Markdown marks, legacy escapes or spoiler content
		description: (htmlToPlainText(post.html) || post.event?.title || "").slice(
			0,
			250
		),
		openGraph: post.author?.avatar
			? { images: [post.author.avatar] }
			: undefined,
		title: name ? `${name}'s Post` : "Post",
	};
}

/** Legacy posts.php / load_post.php: single post, edit (?edit=1) and view source (?source=1). */
export default async function PostPage({ params, searchParams }: Props) {
	const { id } = await params;
	await redirectLegacyId("post", id, (to) => `/activity/${to}`);
	const { edit, source } = await searchParams;
	const data = await load(id);
	if (!data) {
		notFound();
	}
	let mode: "view" | "edit" | "source" = "view";
	if (edit && data.post.canEdit) {
		mode = "edit";
	} else if (source) {
		mode = "source";
	}
	return (
		<PageContainer className="max-w-5xl">
			<h1 className="sr-only">
				{data.post.author ? `Post by ${data.post.author.name}` : "Post"}
			</h1>
			<ComposerRoot
				// Desktop: the width of the post column, beside the Likes card.
				className="lg:mr-[calc(280px+1.5rem)]"
				replyable={data.post.deleted === 0 && mode === "view"}
			>
				<BackLink className="mb-3" href="/activity">
					Feed
				</BackLink>
				<PostDetail data={data} mode={mode} />
			</ComposerRoot>
		</PageContainer>
	);
}
