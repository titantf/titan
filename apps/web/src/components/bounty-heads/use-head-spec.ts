"use client";

import type { HeadLook } from "@hype/contracts/bounty-head";
import type { MercSpec } from "@hype/tf-stage";
import { useMemo } from "react";

import { useCatalog } from "@/components/tf2/use-catalog";
import { headSpec } from "@/components/worn-look/worn-spec";

/** What the 3D stage draws a bounty head from; read once `active`. */
export function useHeadSpec(
	look: HeadLook,
	active = true
): { failed: boolean; spec: MercSpec | null } {
	const { catalog, state } = useCatalog(look.class, active);
	const spec = useMemo(
		() => (catalog ? headSpec(catalog, look) : null),
		[catalog, look]
	);
	return { failed: state === "failed", spec };
}
