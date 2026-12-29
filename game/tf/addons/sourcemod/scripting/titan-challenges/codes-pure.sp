// titan-challenges: which slots of a player count a law module, so that a law
// event reads only those. A death or half a second of walking fires events for
// every player at once, and a player holds up to CHALLENGES_MAX slots. Pure: no
// players, no titan-api (tests/test-titan-challenge-codes.sp). Needs CHALLENGES_MAX.

/** Cells of a slot mask: one bit for each slot. */
#define CODES_WORDS ((CHALLENGES_MAX + 31) / 32)

/** The slot at position `slot` counts the law module `code`. */
void Codes_Add(StringMap codes, const char[] code, int slot)
{
	int mask[CODES_WORDS];
	codes.GetArray(code, mask, sizeof(mask));
	mask[slot >> 5] |= 1 << (slot & 31);
	codes.SetArray(code, mask, sizeof(mask));
}

/** The slot at position `slot` left the list: those after it move up one place. */
void Codes_Erase(StringMap codes, int slot)
{
	StringMapSnapshot snap = codes.Snapshot();
	char code[48];
	int mask[CODES_WORDS];
	for (int i = 0; i < snap.Length; i++)
	{
		snap.GetKey(i, code, sizeof(code));
		codes.GetArray(code, mask, sizeof(mask));
		int moved[CODES_WORDS];
		for (int from = 0; from < CHALLENGES_MAX; from++)
		{
			if (from != slot && Codes_Has(mask, from))
			{
				int to = from > slot ? from - 1 : from;
				moved[to >> 5] |= 1 << (to & 31);
			}
		}
		codes.SetArray(code, moved, sizeof(moved));
	}
	delete snap;
}

/** The slots that count `code`; false when none does. */
bool Codes_Get(StringMap codes, const char[] code, int mask[CODES_WORDS])
{
	return codes != null && codes.GetArray(code, mask, sizeof(mask));
}

bool Codes_Has(const int mask[CODES_WORDS], int slot)
{
	return (mask[slot >> 5] & (1 << (slot & 31))) != 0;
}
