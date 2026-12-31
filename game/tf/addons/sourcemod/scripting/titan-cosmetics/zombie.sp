// titan-cosmetics: the zombie skin (legacy titan/misc/zombie.sp, `!zombie`):
// forced zombie skin, the class's voodoo-cursed soul wearable and Halloween
// voice. The setting `zombieSkin` of the account (#1828), off until chosen; not on
// zombie servers, in prop hunt or on a boss.

static const int g_iVoodooItems[10] = { 0, 5617, 5625, 5618, 5620, 5622, 5619, 5624, 5623, 5621 };

bool g_bZombie[MAXPLAYERS + 1];
int g_iVoodoo[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
Handle g_hZombieTimer[MAXPLAYERS + 1];

void Zombie_Init()
{
	RegConsoleCmd("sm_zom", Command_Zombie, "Toggle the zombie skin");
	RegConsoleCmd("sm_zomb", Command_Zombie, "Toggle the zombie skin");
	RegConsoleCmd("sm_zombie", Command_Zombie, "Toggle the zombie skin");
}

#define ZOMBIE_KEY "zombieSkin"

public Action Command_Zombie(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (Cosmetics_ZombieMode())
	{
		Cosmetics_Reply(client, "This command is not available in this gamemode.");
		return Plugin_Handled;
	}
	bool on = !g_bZombie[client];
	// First, so that the change of the setting does not do it a second time.
	Zombie_Set(client, on);
	if (Choices_TakesOver(client, ZOMBIE_KEY))
	{
		TitanAPI_SetSetting(client, ZOMBIE_KEY, on ? 1 : 0);
	}
	if (on && Zombie_NotHere(client))
	{
		Cosmetics_Reply(client, "Your zombie skin is on, but it does not show in Prop Hunt or on a boss.");
		return Plugin_Handled;
	}
	Cosmetics_Reply(client, on ? "You are now using a zombie skin." : "You are no longer in a zombie skin.");
	return Plugin_Handled;
}

static void Zombie_Set(int client, bool on)
{
	if (on)
	{
		g_bZombie[client] = true;
		Zombie_Zombify(client);
	}
	else
	{
		Zombie_Unzombify(client);
		g_bZombie[client] = false;
	}
}

/** The account's choice on the player, after a load or a change (Choices_Update). */
void Zombie_Sync(int client)
{
	int on;
	if (!Cosmetics_ZombieMode() && Choices_Get(client, ZOMBIE_KEY, on) && (on != 0) != g_bZombie[client])
	{
		Zombie_Set(client, on != 0);
	}
}

/** Prop hunt, and a boss, which keeps its own model. */
static bool Zombie_NotHere(int client)
{
	return Cosmetics_IsPropHunt() || (Cosmetics_BossMode() && GetClientTeam(client) == view_as<int>(TFTeam_Blue));
}

void Zombie_OnSpawn(int client)
{
	if (g_bZombie[client] && !Cosmetics_ZombieMode())
	{
		Zombie_Unzombify(client);
		Zombie_Zombify(client);
	}
}

void Zombie_OnClass(int client)
{
	Zombie_OnSpawn(client);
}

void Zombie_OnInventory(int client)
{
	if (g_bZombie[client] && !Cosmetics_ZombieMode())
	{
		CreateTimer(1.2, Timer_ZombieWearable, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

void Zombie_OnDisconnect(int client)
{
	delete g_hZombieTimer[client];
	g_bZombie[client] = false;
	g_iVoodoo[client] = INVALID_ENT_REFERENCE;
}

void Zombie_Zombify(int client)
{
	if (!IsPlayerAlive(client) || Zombie_NotHere(client))
	{
		return;
	}
	delete g_hZombieTimer[client];
	g_hZombieTimer[client] = CreateTimer(1.0, Timer_ZombieDelay, GetClientUserId(client));
	SetEntProp(client, Prop_Send, "m_bForcedSkin", 1);
	bool spy = TF2_GetPlayerClass(client) == TFClass_Spy;
	switch (GetClientTeam(client))
	{
		case 2:
		{
			SetEntProp(client, Prop_Send, "m_nForcedSkin", spy ? 22 : 4);
		}
		case 3:
		{
			SetEntProp(client, Prop_Send, "m_nForcedSkin", spy ? 23 : 5);
		}
	}
	if (g_bAttrib)
	{
		TF2Attrib_SetByName(client, "player skin override", 1.0);
		TF2Attrib_SetByName(client, "zombiezombiezombiezombie", 1.0);
		TF2Attrib_SetByName(client, "SPELL: Halloween voice modulation", 1.0);
	}
}

public Action Timer_ZombieDelay(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
	{
		g_hZombieTimer[client] = null;
		Zombie_GiveWearable(client);
	}
	return Plugin_Stop;
}

public Action Timer_ZombieWearable(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && g_bZombie[client])
	{
		Zombie_GiveWearable(client);
	}
	return Plugin_Stop;
}

void Zombie_GiveWearable(int client)
{
	if (!Cosmetics_IsHuman(client) || !IsPlayerAlive(client) || Zombie_NotHere(client) || g_hSDKEquipWearable == null
		|| !Titan_CanSpawnEntity())
	{
		return;
	}
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	if (cls < 1 || cls > 9)
	{
		return;
	}
	Zombie_RemoveWearable(client); // a spawn asks twice: once itself, once for its resupply
	int voodoo = CreateEntityByName("tf_wearable");
	if (voodoo <= MaxClients || !IsValidEntity(voodoo))
	{
		return;
	}
	char netClass[64];
	GetEntityNetClass(voodoo, netClass, sizeof(netClass));
	SetEntData(voodoo, FindSendPropInfo(netClass, "m_iItemDefinitionIndex"), g_iVoodooItems[cls]);
	SetEntData(voodoo, FindSendPropInfo(netClass, "m_bInitialized"), 1);
	SetEntData(voodoo, FindSendPropInfo(netClass, "m_iEntityQuality"), 13);
	SetEntData(voodoo, FindSendPropInfo(netClass, "m_iEntityLevel"), 1);
	DispatchSpawn(voodoo);
	SDKCall(g_hSDKEquipWearable, client, voodoo);
	g_iVoodoo[client] = EntIndexToEntRef(voodoo);
}

static void Zombie_RemoveWearable(int client)
{
	int voodoo = EntRefToEntIndex(g_iVoodoo[client]);
	if (voodoo > MaxClients && IsValidEntity(voodoo))
	{
		RemoveEntity(voodoo);
	}
	g_iVoodoo[client] = INVALID_ENT_REFERENCE;
}

void Zombie_Unzombify(int client)
{
	if (!g_bZombie[client])
	{
		return;
	}
	SetEntProp(client, Prop_Send, "m_bForcedSkin", 0);
	if (g_bAttrib)
	{
		TF2Attrib_SetByName(client, "player skin override", 0.0);
		TF2Attrib_SetByName(client, "zombiezombiezombiezombie", 0.0);
		TF2Attrib_SetByName(client, "SPELL: Halloween voice modulation", 0.0);
	}
	delete g_hZombieTimer[client];
	Zombie_RemoveWearable(client);
}
