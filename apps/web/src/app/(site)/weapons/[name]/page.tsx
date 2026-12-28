import { WEAPONDEX_PATH, weaponPagePath } from "@hype/contracts/weapons/dex";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer } from "@/components/site/page-header";
import { parseRobotFilters } from "@/components/weapons/weapon-page/robot-filters";
import {
	loadWeapon,
	loadWeaponRobots,
} from "@/components/weapons/weapon-page/weapon-read";
import { WeaponView } from "@/components/weapons/weapon-page/weapon-view";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ name: string }>;
	searchParams: Promise<PageSearchParams>;
}

export async function generateMetadata({
	params,
}: Pick<Props, "params">): Promise<Metadata> {
	const weapon = await loadWeapon((await params).name);
	if (!weapon) {
		notFound();
	}
	return pageMetadata({
		description: weapon.obtainable
			? `${weapon.name}: its stats, every way to get it with its chance, and the robots and missions that carry it.`
			: `${weapon.name}: its stats, and the robots and missions that carry it. Players can't get it.`,
		// The share picture is the segment's opengraph-image.
		image: null,
		path: weaponPagePath(weapon),
		title: `${weapon.name} · Weapondex`,
	});
}

/**
 * One weapon of the Weapondex (#4586). Without a loading.tsx: with one, an
 * unknown name would answer 200 instead of 404.
 */
export default async function WeaponPage({ params, searchParams }: Props) {
	const [{ name }, query] = await Promise.all([params, searchParams]);
	const filters = parseRobotFilters(query);
	const [weapon, robots] = await Promise.all([
		loadWeapon(name),
		loadWeaponRobots(name, filters),
	]);
	if (!weapon) {
		notFound();
	}
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={breadcrumbList([
					{ name: "Weapondex", path: WEAPONDEX_PATH },
					{ name: weapon.name, path: weaponPagePath(weapon) },
				])}
			/>
			<WeaponView filters={filters} robots={robots} weapon={weapon} />
		</PageContainer>
	);
}
