// Legacy forum.php?new — New Thread form (login required).
import type { Metadata, Route } from "next";
import Link from "next/link";

import { ThreadForm } from "@/components/forum/thread-form";
import type { Category } from "@/components/forum/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetPublicForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "New Thread · Forum" };

export default async function NewThreadPage() {
	const me = await getMe();
	if (!me) {
		return (
			<PageContainer className="max-w-3xl">
				<PageHeader title="New Thread" />
				<SignInRequired
					callbackURL="/forum/new"
					description="Sign in with Steam to start a discussion."
				/>
			</PageContainer>
		);
	}
	const { items: categories } = await apiGetPublicForPage<{
		items: Category[];
	}>("/api/forum/categories");
	return (
		<PageContainer className="max-w-3xl">
			<PageHeader
				description={
					<>
						Start a discussion.{" "}
						<Link
							className="underline underline-offset-2"
							href={"/forum" as Route}
						>
							Back to forum
						</Link>
					</>
				}
				title="New Thread"
			/>
			<ThreadForm categories={categories} />
		</PageContainer>
	);
}
