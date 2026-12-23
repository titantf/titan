// titan-chat: the rules of the tip rotation (tips.sp, #1600), without the server.
// Tested in tests/test-titan-chat-tips.sp.

#define TIPS_MVM_CYCLE 3 // on MvM servers: turns in a cycle, the last one is for a general tip

/** On an MvM server: is this turn (0, 1, 2, ...) for a tip about MvM? */
bool TipsPure_MvmTurn(int turn)
{
	return turn % TIPS_MVM_CYCLE != TIPS_MVM_CYCLE - 1;
}

/** Copies the tag that starts at `pos` and moves `pos` behind it; false when no tag starts there. */
bool TipsPure_NextTag(const char[] entry, int &pos, char[] tag, int maxlength)
{
	if (entry[pos] != '{' || entry[pos + 1] != '{')
	{
		return false;
	}
	int end = StrContains(entry[pos], "}}");
	if (end == -1)
	{
		return false;
	}
	strcopy(tag, end - 1 < maxlength ? end - 1 : maxlength, entry[pos + 2]);
	pos += end + 2;
	return true;
}

/** Does the entry have a mode tag of MvM? */
bool TipsPure_IsMvm(const char[] entry)
{
	char tag[64];
	int pos = 0;
	while (TipsPure_NextTag(entry, pos, tag, sizeof(tag)))
	{
		if (StrEqual(tag, "MVM") || StrEqual(tag, "NORM") || StrEqual(tag, "MA") || StrEqual(tag, "AOT"))
		{
			return true;
		}
	}
	return false;
}

/** The same tip, whatever the tags in front (one tip can be in the list more than once). */
bool TipsPure_Same(const char[] a, const char[] b)
{
	char tag[64];
	int textA = 0, textB = 0;
	while (TipsPure_NextTag(a, textA, tag, sizeof(tag))) {}
	while (TipsPure_NextTag(b, textB, tag, sizeof(tag))) {}
	return StrEqual(a[textA], b[textB]);
}
