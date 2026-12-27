import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { SupplyPage } from "@/components/supply/supply-page";
import { SUPPLY_PAGES, supplySeo } from "@/config/supply-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata(supplySeo("orders"));

export default function SupplyMyOrdersPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	return (
		<RequireSignIn
			callbackURL={SUPPLY_PAGES.orders.path}
			description={SUPPLY_PAGES.orders.description}
			title={SUPPLY_PAGES.daily.title}
		>
			<SupplyPage searchParams={searchParams} />
		</RequireSignIn>
	);
}
