import type { Metadata } from "next";

import { INVENTORY_FIRST_PAGE } from "@/components/inventory/constants";
import { InventoryBrowser } from "@/components/inventory/inventory-browser";
import type {
	InventoryMode,
	InventoryPage as InventoryPageData,
} from "@/components/inventory/types";
import { UserSearch } from "@/components/inventory/user-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Browse and manage your inventory.",
	title: "Inventory",
};

const MODES = new Set<InventoryMode>(["sell", "favourite", "group", "delete"]);

export default async function InventoryPage({
	searchParams,
}: {
	searchParams: Promise<{ category?: string; mode?: string }>;
}) {
	const [{ category, mode }, me] = await Promise.all([searchParams, getMe()]);
	if (!me) {
		return (
			<PageContainer>
				<PageHeader
					description="Look up any player's public inventory."
					title="Inventory"
				/>
				<div className="space-y-6">
					<UserSearch basePath="/inventory" />
					<SignInRequired
						callbackURL="/inventory"
						description="Sign in to manage your own inventory."
					/>
				</div>
			</PageContainer>
		);
	}
	const quickMode =
		mode && MODES.has(mode as InventoryMode)
			? (mode as InventoryMode)
			: "inspect";
	// First page in the first HTML (the client query takes it as initialData).
	const initialPage = await apiGet<InventoryPageData>(
		"/api/inventory/users/me/items",
		{
			...INVENTORY_FIRST_PAGE,
			mode: quickMode,
		}
	).catch(() => undefined);
	return (
		<InventoryBrowser
			initialCategory={category === "cosmetics" ? "Cosmetics" : undefined}
			initialPage={initialPage}
			mode={quickMode}
			user="me"
		/>
	);
}
