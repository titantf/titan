import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@hype/ui/components/accordion";

const A = ({ href, children }: { href: string; children: string }) => (
	<a
		className="underline"
		href={href}
		rel="noopener noreferrer"
		target="_blank"
	>
		{children}
	</a>
);

/** Legacy report.php collapsible guides. */
export function IdentityGuide() {
	return (
		<AccordionItem value="identity">
			<AccordionTrigger>Getting the offender(s) identity</AccordionTrigger>
			<AccordionContent className="text-muted-foreground space-y-3 text-sm">
				<p>
					You will need to submit either the offender's Steam profile link or
					their Steam IDs in the report. Here's how.
				</p>
				<div>
					<h4 className="text-foreground font-medium">
						Method 1: Steam profile
					</h4>
					<ol className="list-decimal space-y-1 pl-5">
						<li>
							Go to Advanced Options and enable "Enable mouse input on the
							scoreboard" under the HUD options.
						</li>
						<li>
							Press <code>TAB</code>, right-click the offender's name and press
							Profile. Copy the page URL from the Steam overlay.
						</li>
					</ol>
				</div>
				<div>
					<h4 className="text-foreground font-medium">
						Method 2: <code>status</code> screenshot
					</h4>
					<ol className="list-decimal space-y-1 pl-5">
						<li>
							Options → Keyboard → Advanced → check "Enable developer console".
						</li>
						<li>
							Press <code>`</code> to open the console, type <code>status</code>{" "}
							and press enter.
						</li>
						<li>
							Screenshot the console output and upload it to{" "}
							<A href="https://imgur.com">imgur</A>.
						</li>
					</ol>
				</div>
				<div>
					<h4 className="text-foreground font-medium">
						Method 3: copy the Steam ID
					</h4>
					<p>
						In the <code>status</code> output, find the offender's name and copy
						the text from <code>[U:1:</code> to <code>]</code> on the same row.
					</p>
				</div>
				<p>
					Please note that we need sufficient evidence to punish a rule breaker.
					Actions such as hacking or aimbotting require proper video footage:
					photos are not enough.
				</p>
			</AccordionContent>
		</AccordionItem>
	);
}

export function EvidenceGuide() {
	return (
		<AccordionItem value="evidence">
			<AccordionTrigger>How to document evidence</AccordionTrigger>
			<AccordionContent className="text-muted-foreground space-y-3 text-sm">
				<div>
					<h4 className="text-foreground font-medium">Screenshots</h4>
					<ol className="list-decimal space-y-1 pl-5">
						<li>Press F5 or F12 in game to capture a screenshot.</li>
						<li>
							In your Steam library open Team Fortress 2 → View Screenshot
							Library → Show on Disk.
						</li>
						<li>
							Upload the screenshots to <A href="https://imgur.com">imgur</A>.
						</li>
					</ol>
				</div>
				<div>
					<h4 className="text-foreground font-medium">Videos</h4>
					<ol className="list-decimal space-y-1 pl-5">
						<li>
							Use any screen recorder (for example{" "}
							<A href="https://www.bandicam.com/free-screen-recorder/">
								Bandicam
							</A>
							) and record full screen.
						</li>
						<li>Upload the recording to YouTube (unlisted is fine).</li>
						<li>Copy the video URL and attach it to your report.</li>
					</ol>
				</div>
				<p>
					We only accept images, screenshots and videos as evidence. Demo files
					are not accepted as they take too long to review.
				</p>
			</AccordionContent>
		</AccordionItem>
	);
}

export function Guides({ identity = false }: { identity?: boolean }) {
	return (
		<Accordion className="bg-card rounded-2xl px-4">
			{identity ? <IdentityGuide /> : null}
			<EvidenceGuide />
		</Accordion>
	);
}
