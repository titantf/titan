#if defined _titan_common_chat_state_included
	#endinput
#endif
#define _titan_common_chat_state_included

// The state in front of a chat line, as TF2 draws it: *DEAD*, *SPEC*, (TEAM), *DEAD*(TEAM) and
// *SPEC*(TEAM). An equipped Dead Tag or Spectator Tag takes the place of the word and keeps the stars
// (titantf/titan#1535). The stars are drawn here only: item names and saved texts stay plain. The website
// draws the same with starTag (@hype/contracts/item-effects). Tests: tests/test-titan-chat-state.sp.

/** "GHOST" and "*GHOST*" both give "*GHOST*"; a tag without words gives plain ("*DEAD*" or "*SPEC*"). */
stock void Titan_StarTag(const char[] tag, const char[] plain, char[] out, int maxlen)
{
	int first = 0;
	int end = strlen(tag);
	while (tag[first] == '*')
	{
		first++;
	}
	while (end > first && tag[end - 1] == '*')
	{
		end--;
	}
	if (end <= first)
	{
		strcopy(out, maxlen, plain);
		return;
	}
	char words[64];
	int size = end - first + 1;
	strcopy(words, size < sizeof(words) ? size : sizeof(words), tag[first]);
	Format(out, maxlen, "*%s*", words);
}

/**
 * The state of a line with the space after it, or "" for a living player's public line. tag and color
 * (RRGGBB) are the player's equipped Dead Tag or Spectator Tag, "" without one.
 */
stock void Titan_ChatState(bool dead, bool spectator, bool teamOnly, const char[] tag, const char[] color, char[] out, int maxlen)
{
	out[0] = '\0';
	if (dead || spectator)
	{
		char state[72];
		Titan_StarTag(tag, dead ? "*DEAD*" : "*SPEC*", state, sizeof(state));
		if (tag[0] != '\0')
		{
			Format(out, maxlen, "\x07%s%s\x01", color, state);
		}
		else
		{
			strcopy(out, maxlen, state);
		}
	}
	if (teamOnly)
	{
		StrCat(out, maxlen, "(TEAM)");
	}
	if (out[0] != '\0')
	{
		StrCat(out, maxlen, " ");
	}
}
