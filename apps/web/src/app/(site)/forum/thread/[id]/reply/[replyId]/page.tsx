import { plainPlayerName } from "@hype/contracts/colour-codes";
import { htmlToPlainText } from "@hype/contracts/html-text";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ComposerRoot } from "@/components/composer/composer-root";
import { threadPath } from "@/components/forum/reply-href";
import { ForumReplyPage } from "@/components/forum/reply-page";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { loadForumReply } from "@/lib/forum-reply-page";
import { describe, pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ id: string; replyId: string }>;
}

const load = async ({ params }: Props) => {
	const { id, replyId } = await params;
	return loadForumReply(id, replyId);
};

export async function generateMetadata(props: Props): Promise<Metadata> {
	const data = await load(props);
	if (!data?.reply) {
		return { title: "Thread not found" };
	}
	const { detail, reply } = data;
	const { main } = reply;
	const title = `${plainPlayerName(main.author.name)}'s Reply · Forum`;
	// Folded after reports (#201): nothing of its text outside the page.
	const text = main.fold ? "" : describe(htmlToPlainText(main.html));
	return pageMetadata({
		description:
			text || `A reply to ${detail.thread.title} on the titan.tf forum.`,
		// opengraph-image.tsx next to this page draws the reply's card.
		image: null,
		// Reported (#201): folded on the page, so not in search results either.
		noindex: Boolean(main.fold),
		path: `${threadPath(detail.thread.id)}/reply/${main.id}`,
		title,
		type: "article",
	});
}

/** One reply of a forum thread, with its own link to share (#224, #1416). */
export default async function ForumReply(props: Props) {
	const data = await load(props);
	if (!data) {
		notFound();
	}
	const { detail, reply } = data;
	const { thread, viewer } = detail;
	const path = threadPath(thread.id);
	if (!reply) {
		// The reply is gone: its thread says what is left.
		redirect(path);
	}
	const { comments, main } = reply;
	const name = plainPlayerName(main.author.name);
	return (
		<PageContainer className="max-w-3xl [--post-bleed:1rem]">
			<JsonLd
				data={[
					breadcrumbList([
						{ name: "Forum", path: "/forum" },
						{ name: thread.title, path },
						{ name: `Reply by ${name}`, path: `${path}/reply/${main.id}` },
					]),
				]}
			/>
			<h1 className="sr-only">Reply by {name}</h1>
			<ComposerRoot
				replyable={
					!(thread.locked || thread.archived) &&
					(viewer.canComment || !viewer.signedIn)
				}
				replyTo={main.author.name}
			>
				<BackLink href={path}>Thread</BackLink>
				{/* Its own state per reply: a reply opens another one here. */}
				<ForumReplyPage
					detail={detail}
					id={main.id}
					initial={comments}
					key={main.id}
				/>
			</ComposerRoot>
		</PageContainer>
	);
}
