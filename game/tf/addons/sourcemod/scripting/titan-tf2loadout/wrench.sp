// titan-tf2loadout: an Engineer's sentry outlives the swap of the wrench. TF2 blows it up when a Gunslinger comes or goes
// (CTFWrench::Equip and Detach). With a loadout that happens whenever TF2 gives the player's own one and ours goes over
// it in the same frame (give.sp). So while ours is or was in the slot, both functions do not see the sentry, and it goes
// only when the player really ends up with the other kind (Wrench_After).
//
// Both look for the sentry with CTFPlayer::GetObjectOfType, which leaves disposable ones out: for the length of the
// call the player's sentry says that it is one.

#define WRENCH_GAMEDATA "titan.wrench"
#define WRENCH_EQUIP "CTFWrench::Equip"
#define WRENCH_DETACH "CTFWrench::Detach"
#define WRENCH_SLOT 2
#define WRENCH_SENTRIES 4
#define WRENCH_KILLME 1 // EFL_KILLME: gone at the end of the frame

static DynamicDetour s_hEquip;
static DynamicDetour s_hDetach;
/* What the player had when our wrench came or was last seen: 1 a Gunslinger, 0 another one, -1 none of ours: TF2 decides. */
static int s_iHad[MAXPLAYERS + 1] = { -1, ... };
static int s_iHidden[WRENCH_SENTRIES];
static int s_iHiddenCount;

void Wrench_Start()
{
	GameData conf = new GameData(WRENCH_GAMEDATA);
	if (conf != null)
	{
		s_hEquip = DynamicDetour.FromConf(conf, WRENCH_EQUIP);
		s_hDetach = DynamicDetour.FromConf(conf, WRENCH_DETACH);
		delete conf;
	}
	if (s_hEquip == null || s_hDetach == null
		|| !s_hEquip.Enable(Hook_Pre, Wrench_OnEquip) || !s_hEquip.Enable(Hook_Post, Wrench_OnEquipped)
		|| !s_hDetach.Enable(Hook_Pre, Wrench_OnDetach) || !s_hDetach.Enable(Hook_Post, Wrench_OnDetached))
	{
		LogError("titan-tf2loadout: a Gunslinger from a loadout costs the sentry at every resupply (gamedata %s.txt)", WRENCH_GAMEDATA);
		return;
	}
	LogMessage("titan-tf2loadout: a loadout's wrench keeps the sentry");
}

void Wrench_Forget(int client)
{
	s_iHad[client] = -1;
}

/** Another item comes into the slot. */
void Wrench_Before(int client, int slot)
{
	int weapon = GetPlayerWeaponSlot(client, WRENCH_SLOT);
	if (slot == WRENCH_SLOT && s_iHad[client] == -1 && weapon != -1 && TF2_GetPlayerClass(client) == TFClass_Engineer)
	{
		s_iHad[client] = Wrench_Kind(weapon);
	}
}

/** The player has the wrench they keep: with the other kind their sentry goes now, as in TF2. */
void Wrench_After(int client, int slot)
{
	if (slot != WRENCH_SLOT || !IsPlayerAlive(client))
	{
		return;
	}
	if (TF2_GetPlayerClass(client) != TFClass_Engineer)
	{
		s_iHad[client] = -1;
		return;
	}
	int weapon = GetPlayerWeaponSlot(client, WRENCH_SLOT);
	if (weapon == -1)
	{
		return;
	}
	int kind = Wrench_Kind(weapon);
	if (s_iHad[client] != -1 && s_iHad[client] != kind)
	{
		Wrench_TakeSentry(client);
	}
	s_iHad[client] = Weapons_IsOurs(client, WRENCH_SLOT) ? kind : -1;
}

static int Wrench_Kind(int weapon)
{
	return GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") == RAND_GUNSLINGER ? 1 : 0;
}

/** The player's next sentry after `sentry`, -1 for none. Disposable ones (MvM) are none of the wrench's. */
static int Wrench_NextSentry(int client, int sentry)
{
	while ((sentry = FindEntityByClassname(sentry, "obj_sentrygun")) != -1)
	{
		if (GetEntPropEnt(sentry, Prop_Send, "m_hBuilder") == client && !GetEntProp(sentry, Prop_Send, "m_bDisposableBuilding")
			&& !(GetEntProp(sentry, Prop_Data, "m_iEFlags") & WRENCH_KILLME))
		{
			return sentry;
		}
	}
	return -1;
}

static void Wrench_TakeSentry(int client)
{
	int sentry = Wrench_NextSentry(client, -1);
	if (sentry != -1)
	{
		SetVariantInt(GetEntProp(sentry, Prop_Send, "m_iHealth") + 1);
		AcceptEntityInput(sentry, "RemoveHealth");
	}
}

/* --------------------------------- TF2 ----------------------------------- */

public MRESReturn Wrench_OnEquip(int weapon, DHookParam params)
{
	Wrench_Hide(params.IsNull(1) ? 0 : params.Get(1));
	return MRES_Ignored;
}

public MRESReturn Wrench_OnEquipped(int weapon, DHookParam params)
{
	Wrench_Show();
	return MRES_Ignored;
}

public MRESReturn Wrench_OnDetach(int weapon)
{
	Wrench_Hide(GetEntPropEnt(weapon, Prop_Send, "m_hOwner"));
	return MRES_Ignored;
}

public MRESReturn Wrench_OnDetached(int weapon)
{
	Wrench_Show();
	return MRES_Ignored;
}

static void Wrench_Hide(int client)
{
	// Another class: TF2 takes all buildings.
	if (!Tf2L_IsHuman(client) || s_iHad[client] == -1 || TF2_GetPlayerClass(client) != TFClass_Engineer)
	{
		return;
	}
	int sentry = -1;
	bool any = false;
	while (s_iHiddenCount < WRENCH_SENTRIES && (sentry = Wrench_NextSentry(client, sentry)) != -1)
	{
		SetEntProp(sentry, Prop_Send, "m_bDisposableBuilding", 1);
		s_iHidden[s_iHiddenCount++] = EntIndexToEntRef(sentry);
		any = true;
	}
	if (any)
	{
		Wrench_Later(client);
	}
}

static void Wrench_Show()
{
	while (s_iHiddenCount > 0)
	{
		int sentry = EntRefToEntIndex(s_iHidden[--s_iHiddenCount]);
		if (sentry > MaxClients)
		{
			SetEntProp(sentry, Prop_Send, "m_bDisposableBuilding", 0);
		}
	}
}

/** Every plugin has given its weapons by then. */
void Wrench_Later(int client)
{
	if (TF2_GetPlayerClass(client) == TFClass_Engineer || s_iHad[client] != -1)
	{
		RequestFrame(Wrench_OnFrame, GetClientUserId(client));
	}
}

public void Wrench_OnFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (client != 0 && IsClientInGame(client))
	{
		Wrench_After(client, WRENCH_SLOT);
	}
}
