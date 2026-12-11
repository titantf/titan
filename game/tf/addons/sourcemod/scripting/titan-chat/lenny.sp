// titan-chat: chat easter eggs (legacy titan/chat/lenny.sp). "42", "427" or
// "stanley" become a random Stanley Parable line (Christmas lines in the
// Christmas season); during April Fools a message with "lol", "lmao",
// "never"… becomes a Rick Astley lyric. The lines are in lenny_data.sp.

static const char s_StanleyTriggers[][] = { "42", "427", "stanley" };                // the whole message, any case
static const char s_LaughTriggers[][] = { "lol", "lmao", "lmfao", "( ͡° ͜ʖ ͡°)", "never" }; // anywhere, any case

/** A random line of `lines` into `out`. */
static void Lenny_Pick(const char[][] lines, int count, char[] out, int maxlen)
{
	strcopy(out, maxlen, lines[GetRandomInt(0, count - 1)]);
}

/** `message` is one of `words` (whole), or holds one (`anywhere`), ignoring case. */
static bool Lenny_Triggers(const char[] message, const char[][] words, int count, bool anywhere)
{
	for (int i = 0; i < count; i++)
	{
		if (anywhere ? StrContains(message, words[i], false) != -1 : StrEqual(message, words[i], false))
		{
			return true;
		}
	}
	return false;
}

/** Replace `message` with an easter-egg line when it triggers one. */
void Lenny_ApplyEasterEggs(char[] message, int maxlen)
{
	if (Lenny_Triggers(message, s_StanleyTriggers, sizeof(s_StanleyTriggers), false))
	{
		if (Season_IsActive(Season_Christmas))
		{
			Lenny_Pick(g_sLenny_Christmas, sizeof(g_sLenny_Christmas), message, maxlen);
		}
		else
		{
			Lenny_Pick(g_sLenny_Normal, sizeof(g_sLenny_Normal), message, maxlen);
		}
		return;
	}
	if (Season_IsActive(Season_AprilFools) && Lenny_Triggers(message, s_LaughTriggers, sizeof(s_LaughTriggers), true))
	{
		Lenny_Pick(g_sLenny_AprilFools, sizeof(g_sLenny_AprilFools), message, maxlen);
	}
}
