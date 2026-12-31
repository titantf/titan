// titan-mvm: a player never has more than two disposable sentries (#3467).
//
// On 27 Dec 2026 an MvM server crashed in a run after an Engineer bought Disposable Sentry four times. The sigsegv
// extension hides such sentries from the list of buildings that each player's game gets. It miscounts that list from
// three of them on, so the server reads past its end. Some upgrade lists sell far more than two: Machine Attacks gives
// two for each level, up to 36.
//
//   built      when one too many is built, the oldest goes in the same frame, before the list is sent
//   bought     a level that would give nothing more is turned down at the station and in !upgrades before TF2 takes
//              cash, and the player reads why. Auto-upgrade does not ask for it (#5133). Selling a level still works
//
// Not a hook on the two functions of the crash: the server may run them on other threads, where no plugin can run.
// titan-mvm.sp calls Disposable_Init and Disposable_BeforeCommand.

#define DISPOSABLE_ATTRIBUTE "engy disposable sentries"
#define DISPOSABLE_ATTRIBUTE_INDEX 351
#define DISPOSABLE_KILLME (1 << 0) // EFL_KILLME: goes at the end of the frame
#define DISPOSABLE_LIST 32

static float s_fDisposableBuilt[2048 + 1];       // when a sentry was built

void Disposable_Init()
{
	HookEvent("player_builtobject", Event_DisposableBuilt);
	LogMessage("disposable sentries: at most %d for each player, the oldest goes when one more is built (#3467)", DISPOSABLE_MOST);
}

/* ------------------------------ built ------------------------------------- */

public void Event_DisposableBuilt(Event event, const char[] name, bool dontBroadcast)
{
	int sentry = event.GetInt("index");
	if (!Mvm_IsMvM() || sentry <= MaxClients || sentry > 2048 || !IsValidEntity(sentry))
	{
		return;
	}
	char class[32];
	GetEntityClassname(sentry, class, sizeof(class));
	int builder = StrEqual(class, "obj_sentrygun") ? GetEntPropEnt(sentry, Prop_Send, "m_hBuilder") : -1;
	if (builder < 1 || builder > MaxClients)
	{
		return;
	}
	s_fDisposableBuilt[sentry] = GetGameTime();
	Disposable_Trim(builder, sentry);
	// TF2 may mark the new one as disposable only after this event.
	RequestFrame(Frame_DisposableCheck, GetClientUserId(builder));
}

public void Frame_DisposableCheck(int userid)
{
	int builder = GetClientOfUserId(userid);
	if (builder > 0 && IsClientInGame(builder))
	{
		Disposable_Trim(builder, -1);
	}
}

/** Takes the oldest away until no more than allowed stand. `fresh` is the one that is built now: it stays. */
static void Disposable_Trim(int builder, int fresh)
{
	int sentries[DISPOSABLE_LIST], count, normal;
	float built[DISPOSABLE_LIST];
	bool extra;
	int sentry = -1;
	while ((sentry = FindEntityByClassname(sentry, "obj_sentrygun")) != -1)
	{
		if (GetEntPropEnt(sentry, Prop_Send, "m_hBuilder") != builder || sentry > 2048
			|| (GetEntProp(sentry, Prop_Data, "m_iEFlags") & DISPOSABLE_KILLME))
		{
			continue;
		}
		bool disposable = GetEntProp(sentry, Prop_Send, "m_bDisposableBuilding") != 0;
		if (sentry == fresh)
		{
			extra = disposable;
			continue;
		}
		if (!disposable)
		{
			normal++;
			continue;
		}
		if (count < DISPOSABLE_LIST)
		{
			built[count] = s_fDisposableBuilt[sentry];
			sentries[count++] = sentry;
		}
	}
	// A second sentry can only be a disposable one, marked or not yet.
	int most = DISPOSABLE_MOST - (fresh != -1 && (extra || normal > 0) ? 1 : 0);
	int at;
	while ((at = Disposable_TooOld(built, count, most)) != -1)
	{
		Disposable_Remove(sentries[at], fresh == -1);
		count--;
		sentries[at] = sentries[count];
		built[at] = built[count];
	}
}

/** As if it was shot down; `late`: that did not work or came a frame late, so it goes at once and the log says so. */
static void Disposable_Remove(int sentry, bool late)
{
	if (late)
	{
		LogMessage("disposable sentries: one too many was still there a frame later");
	}
	else
	{
		SetVariantInt(99999);
		AcceptEntityInput(sentry, "RemoveHealth");
	}
	if (IsValidEntity(sentry) && !(GetEntProp(sentry, Prop_Data, "m_iEFlags") & DISPOSABLE_KILLME))
	{
		RemoveEntity(sentry);
	}
}

/* ------------------------------ bought ------------------------------------ */

/** From OnClientCommandKeyValues, after UpLists_BeforeCommand: the places are TF2's own by then. */
void Disposable_BeforeCommand(int client, const char[] command, KeyValues kv)
{
	if (!StrEqual(command, "MVM_Upgrade", false) || TF2_GetPlayerClass(client) != TFClass_Engineer
		|| !UpgradeMenu_Refresh() || !kv.GotoFirstSubKey())
	{
		return; // TF2's own list sells one level
	}
	UpgradeEntry entry;
	float total = Disposable_Total(client);
	bool refused;
	do
	{
		int place = kv.GetNum("upgrade", -1), wanted = kv.GetNum("count");
		if (place < 0 || place >= g_hUpgrades.Length)
		{
			continue;
		}
		g_hUpgrades.GetArray(place, entry);
		if (!StrEqual(entry.attr, DISPOSABLE_ATTRIBUTE, false))
		{
			continue;
		}
		int levels = wanted > 0 ? Disposable_Levels(total, entry.increment, wanted) : wanted;
		total += entry.increment * float(levels);
		if (levels == wanted)
		{
			continue;
		}
		refused = true;
		if (levels > 0)
		{
			kv.SetNum("count", levels);
		}
		else
		{
			kv.SetNum("upgrade", -1); // TF2 ignores place -1
		}
	}
	while (kv.GotoNextKey());
	kv.Rewind();
	if (refused && !g_bUpOwn) // auto-upgrade and !upgrades look before they ask
	{
		Disposable_Tell(client);
	}
}

/** True when the upgrade can give the player no more: they have all the disposable sentries they can have. */
bool Disposable_Full(int client, const char[] attribute)
{
	return StrEqual(attribute, DISPOSABLE_ATTRIBUTE, false) && Disposable_Levels(Disposable_Total(client), 1.0, 1) == 0;
}

/** !upgrades asks before it buys. True, and the player reads why, when they have what the upgrade can give. */
bool Disposable_Refuses(int client, const char[] attribute)
{
	if (!Disposable_Full(client, attribute))
	{
		return false;
	}
	Disposable_Tell(client);
	return true;
}

static void Disposable_Tell(int client)
{
	Titan_PrintToChat(client, "You can have %d disposable sentries at most: more can crash the server. You did not pay for another level.",
		DISPOSABLE_MOST);
}

/** What the upgrade gives the player now, on them or on what they carry (the build PDA). */
static float Disposable_Total(int client)
{
	if (GetFeatureStatus(FeatureType_Native, "TF2Attrib_GetByDefIndex") != FeatureStatus_Available)
	{
		return 0.0; // what is built is still limited
	}
	float total = Disposable_On(client);
	for (int i = 0; i < GetEntPropArraySize(client, Prop_Send, "m_hMyWeapons"); i++)
	{
		int weapon = GetEntPropEnt(client, Prop_Send, "m_hMyWeapons", i);
		if (weapon != -1)
		{
			total += Disposable_On(weapon);
		}
	}
	return total;
}

static float Disposable_On(int entity)
{
	Address attribute = TF2Attrib_GetByDefIndex(entity, DISPOSABLE_ATTRIBUTE_INDEX);
	return attribute == Address_Null ? 0.0 : TF2Attrib_GetValue(attribute);
}
