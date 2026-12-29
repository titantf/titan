"use client";

import dynamic from "next/dynamic";
import { pageFirst } from "@/components/site/page-first";
import { optionalPart } from "@/lib/optional-part";

import { MedalsPlace } from "./profile-medals-place";

/** Its code ahead of time (./late-sections). */
export const loadMedals = () => import("./profile-medals-card");

/*
 * The profile's Medals card in a chunk of its own: the medal collection and
 * its art would otherwise be first-load JS of every profile (bundle budget).
 * Its place is there until its reads are in, and the page does not wait for it.
 */
export const ProfileMedalsCard = pageFirst(
	dynamic(() =>
		optionalPart(
			import("./profile-medals-card").then((m) => m.ProfileMedalsCard)
		)
	),
	<MedalsPlace />
);
