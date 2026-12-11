import { permanentRedirect } from "next/navigation";

/** Titan+ cosmetics are edited in the settings shell (core settings API). */
export default function PlusSettingsRedirect() {
	permanentRedirect("/settings/plus");
}
