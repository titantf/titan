import type { AdminUserDetail } from "@hype/contracts/admin";
import { ChevronLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminRole } from "@/components/admin/require-role";
import { UserDetail } from "@/components/admin/user-detail";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Player" };

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

export default async function AdminUserPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const me = await requireAdminRole("mod", `/admin/users/${id}`);
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	const detail = await apiGetForPage<AdminUserDetail>(
		`/api/admin/users/${id}`,
		undefined,
		{ callbackURL: `/admin/users/${id}` }
	);
	return (
		<PageContainer className="max-w-7xl">
			<Link
				className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center gap-1 rounded-md text-sm"
				href="/admin/users"
			>
				<ChevronLeftIcon aria-hidden className="size-4" />
				Players
			</Link>
			<UserDetail
				initial={detail}
				viewerId={me.user.id}
				viewerRole={me.user.role}
			/>
		</PageContainer>
	);
}
