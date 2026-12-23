// Title holders are on the titles page itself (#1432); this address goes there.
import { permanentRedirect } from "next/navigation";

export default function TitleHoldersRoute() {
	permanentRedirect("/titles");
}
