// The progress hint of a contract (titantf/titan#1558): one line that names
// the kind of contract first, so a player with several knows which one moved.
//   Daily Contract: Get 10 kills +1 [3/10]
//   Campaign Contract: Boss Hunter from Machine Attacks campaign +1 [3/10]
// The game cuts a hint at about 253 bytes. The numbers are the point of the
// line, so a long name is shortened first, then the campaign, and a hint of
// several contracts only takes whole lines. Needs <titan/common/utf8>.
#if defined _titan_common_contract_hint_included
 #endinput
#endif
#define _titan_common_contract_hint_included

/** Bytes of one line: two of them and the line break fit in one hint. */
#define TITAN_HINT_LINE 125
/** Bytes of text the game shows in one hint. */
#define TITAN_HINT_BYTES 252

/** `text` cut in place to at most `bytes` bytes: whole characters, "..." at the end when it was longer. */
stock void Titan_HintCut(char[] text, int bytes)
{
	if (strlen(text) <= bytes)
	{
		return;
	}
	if (bytes < 4)
	{
		text[0] = '\0';
		return;
	}
	int end = Titan_Utf8Back(text, 0, bytes - 3);
	while (end > 0 && text[end - 1] == ' ')
	{
		end--;
	}
	text[end++] = '.';
	text[end++] = '.';
	text[end++] = '.';
	text[end] = '\0';
}

/** True when `text` ends in the word "campaign", so the hint does not say it twice. */
stock bool Titan_HintIsCampaign(const char[] text)
{
	int at = strlen(text) - 8;
	return at >= 0 && (at == 0 || text[at - 1] == ' ') && StrEqual(text[at], "campaign", false);
}

/**
 * "<label>: <name> from <campaign> campaign<tail>" in at most TITAN_HINT_LINE
 * bytes. `campaign` may be empty. The label and the tail are never cut.
 */
stock void Titan_ContractText(char[] out, int maxlen, const char[] label, const char[] name, const char[] campaign, const char[] tail)
{
	char title[192];
	char from[128];
	char last[12];
	strcopy(title, sizeof(title), name);
	strcopy(from, sizeof(from), campaign);
	int room = TITAN_HINT_LINE - strlen(label) - 2 - strlen(tail);
	int words = 0;
	if (from[0] != '\0')
	{
		if (!Titan_HintIsCampaign(from))
		{
			strcopy(last, sizeof(last), " campaign");
		}
		words = 6 + strlen(last); // " from " and " campaign"
		int left = room - words - strlen(from);
		// The name gives way first, down to half of the room; then the campaign.
		Titan_HintCut(title, left > room / 2 ? left : room / 2);
		Titan_HintCut(from, room - words - strlen(title));
	}
	else
	{
		Titan_HintCut(title, room);
	}
	if (from[0] != '\0')
	{
		FormatEx(out, maxlen, "%s: %s from %s%s%s", label, title, from, last, tail);
	}
	else
	{
		FormatEx(out, maxlen, "%s: %s%s", label, title, tail);
	}
}

/** One progress line: "<label>: <name> from <campaign> campaign +<added> [<have>/<goal>]". */
stock void Titan_ContractLine(char[] out, int maxlen, const char[] label, const char[] name, const char[] campaign,
	const char[] added, const char[] have, const char[] goal)
{
	char tail[64];
	FormatEx(tail, sizeof(tail), " +%s [%s/%s]", added, have, goal);
	Titan_ContractText(out, maxlen, label, name, campaign, tail);
}

/** Adds one whole line to a hint. False, and nothing added, when it does not fit any more. */
stock bool Titan_HintAdd(char[] hint, int maxlen, const char[] line)
{
	int size = strlen(hint) + strlen(line) + (hint[0] != '\0' ? 1 : 0);
	if (line[0] == '\0' || size > TITAN_HINT_BYTES || size >= maxlen)
	{
		return false;
	}
	if (hint[0] != '\0')
	{
		StrCat(hint, maxlen, "\n");
	}
	StrCat(hint, maxlen, line);
	return true;
}

/** The first hint of each kind since the plugin loaded goes to the server log, so a release can be checked. */
stock void Titan_HintProof(const char[] label, const char[] line)
{
	static StringMap seen;
	if (seen == null)
	{
		seen = new StringMap();
	}
	if (seen.SetValue(label, 1, false))
	{
		LogMessage("First %s hint: %s", label, line);
	}
}
