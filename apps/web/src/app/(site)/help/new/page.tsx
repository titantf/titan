import { hasRole } from "@hype/auth/role-rank";
import type { HelpCategory } from "@hype/contracts/support";
import type { Metadata } from "next";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { ArticleEditor } from "@/components/support/article-editor";
import { SupportTabs } from "@/components/support/support-tabs";
import { apiGet } from "@/lib/api";
import { NOINDEX } from "@/lib/seo";
import { getMe } from "@/lib/session";
import { roleOf } from "@/lib/staff-role";

export const metadata: Metadata = { ...NOINDEX, title: "New Article" };

export default async function NewArticlePage() {
	const [me, cats] = await Promise.all([
		getMe(),
		apiGet<{ items: HelpCategory[] }>("/api/support/help/categories"),
	]);
	return (
		<PageContainer className="max-w-4xl">
			<SupportTabs />
			<BackLink className="mb-3" href="/help">
				Help Center
			</BackLink>
			<PageHeader
				description="Share what you know. Markdown is supported."
				title="New Article"
			/>
			{me ? (
				<ArticleEditor
					categories={cats.items}
					isStaff={hasRole(roleOf(me), "mod")}
				/>
			) : (
				<SignInRequired description="Sign in with Steam to write an article." />
			)}
		</PageContainer>
	);
}
