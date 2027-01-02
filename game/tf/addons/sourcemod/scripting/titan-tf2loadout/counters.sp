// titan-tf2loadout: what each Strange item of a loadout counts by itself
// (#1911): on weapons, hats, and a Spy's Sapper or an Engineer's Construction
// PDA (Weapons_Dress). When it counts is in events.sp, kills on players in
// weapons.sp. The counts go to the site with those of the Strange Parts (counts.sp).

/** Places of a player for an item that counts: the weapon slots, then the hats. */
#define COUNTERS_PLACES (TF2L_SLOTS + TF2L_HATS)

/* The item in each place (client * COUNTERS_PLACES + place), its number and what it counts, the main one first. */
static int s_iItemRef[(MAXPLAYERS + 1) * COUNTERS_PLACES];
static int s_iItemNumber[(MAXPLAYERS + 1) * COUNTERS_PLACES];
static int s_iTypeCount[(MAXPLAYERS + 1) * COUNTERS_PLACES];
static int s_iTypes[(MAXPLAYERS + 1) * COUNTERS_PLACES][TF2L_COUNTERS];
/* It is the player's own Sapper or PDA with our counts on it. */
static bool s_bDressed[(MAXPLAYERS + 1) * COUNTERS_PLACES];

/** This item stands in the place now. One that is not Strange counts nothing. */
void Counters_Put(int client, int place, int entity, const Tf2Item item, bool dressed = false)
{
	int i = client * COUNTERS_PLACES + place;
	s_iItemRef[i] = EntIndexToEntRef(entity);
	s_iItemNumber[i] = item.defindex;
	s_iTypeCount[i] = item.counterCount;
	for (int n = 0; n < item.counterCount; n++)
	{
		s_iTypes[i][n] = item.counterTypes[n];
	}
	s_bDressed[i] = dressed;
}

static void Counters_Clear(int client, int from, int to)
{
	for (int place = from; place < to; place++)
	{
		int i = client * COUNTERS_PLACES + place;
		// The Sapper or PDA may stay with the player when their loadout has none any more.
		int entity = s_bDressed[i] ? EntRefToEntIndex(s_iItemRef[i]) : -1;
		if (entity > MaxClients && g_bAttrib)
		{
			Items_ClearCounters(entity);
		}
		s_iItemRef[i] = INVALID_ENT_REFERENCE;
		s_iTypeCount[i] = 0;
		s_bDressed[i] = false;
	}
}

void Counters_ForgetWeapon(int client, int slot)
{
	Counters_Clear(client, slot, slot + 1);
}

void Counters_ForgetHats(int client)
{
	Counters_Clear(client, TF2L_SLOTS, COUNTERS_PLACES);
}

/** The item in this weapon slot counts kills first, under any name: they give its rank. */
bool Counters_RanksKills(int client, int slot)
{
	int i = client * COUNTERS_PLACES + slot;
	return s_iTypeCount[i] > 0 && Tf2L_CountType(s_iTypes[i][0]) == TF2L_KILLS;
}

/** What that item counts first, -1 for nothing. */
int Counters_Main(int client, int slot)
{
	int i = client * COUNTERS_PLACES + slot;
	return s_iTypeCount[i] > 0 ? s_iTypes[i][0] : -1;
}

/** The newest counts go on the item in this place. */
void Counters_ShowPlace(int client, int place)
{
	int i = client * COUNTERS_PLACES + place;
	int entity = EntRefToEntIndex(s_iItemRef[i]);
	if (!g_bAttrib || entity <= MaxClients)
	{
		return;
	}
	for (int n = 0; n < s_iTypeCount[i]; n++)
	{
		Items_SetCounter(entity, n, s_iTypes[i][n], Fetch_CountOf(client, s_iItemNumber[i], Tf2L_CountType(s_iTypes[i][n])));
	}
}

void Counters_Show(int client)
{
	for (int place = 0; place < COUNTERS_PLACES; place++)
	{
		Counters_ShowPlace(client, place);
	}
}

/** The item itself counts this. */
bool Counters_Has(int client, int entity, int type)
{
	for (int place = 0; entity > MaxClients && place < COUNTERS_PLACES; place++)
	{
		int i = client * COUNTERS_PLACES + place;
		if (EntRefToEntIndex(s_iItemRef[i]) == entity)
		{
			return Counters_Counts(i, type);
		}
	}
	return false;
}

static bool Counters_Counts(int i, int type)
{
	for (int n = 0; n < s_iTypeCount[i]; n++)
	{
		if (s_iTypes[i][n] == type)
		{
			return true;
		}
	}
	return false;
}

/** `add` more on each of the player's items that count this; with `only`, on that item alone. */
void Counters_Count(int client, int type, int add = 1, int only = -1)
{
	if (add <= 0)
	{
		return;
	}
	for (int place = 0; place < COUNTERS_PLACES; place++)
	{
		int i = client * COUNTERS_PLACES + place;
		int entity = EntRefToEntIndex(s_iItemRef[i]);
		if (entity <= MaxClients || (only != -1 && entity != only) || !Counters_Counts(i, type))
		{
			continue;
		}
		int count = Counts_Add(client, s_iItemNumber[i], type, add);
		if (s_iTypes[i][0] == type)
		{
			Counts_TellRank(client, s_iItemNumber[i], type, count, add);
		}
		Counts_ShowSoon(client);
	}
}
