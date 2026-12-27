// Admin commands (legacy titan/admin/command.sp rows of the supply features).
// sm_spawncoins is gone: the legacy coin spawner was already a no-op.

void Commands_Register()
{
	RegAdminCmd("sm_supplydrop", Command_SupplyDrop, ADMFLAG_CHEATS, "Spawn a supply drop where you stand");
	RegAdminCmd("sm_vault", Command_Vault, ADMFLAG_CHEATS, "Spawn a vault where you stand");
	RegAdminCmd("sm_supplychest", Command_SupplyChest, ADMFLAG_CHEATS, "Spawn supply chests (first one where you stand)");
	RegAdminCmd("sm_trashbag", Command_TrashBag, ADMFLAG_CHEATS, "Spawn a trash bag to search where you stand");
	RegAdminCmd("sm_cardboardbox", Command_CardboardBox, ADMFLAG_CHEATS, "Spawn a cardboard box to search where you stand");
	RegAdminCmd("sm_supplyfaucet", Command_SupplyFaucet, ADMFLAG_CHEATS, "sm_supplyfaucet [tier 0-7] - spawn a supply faucet where you stand (tier honoured on dev servers)");
	RegAdminCmd("sm_itemdrop", Command_ItemDrop, ADMFLAG_CHEATS, "Spawn an item drop box where you stand");
	RegAdminCmd("sm_spawngems", Command_SpawnGems, ADMFLAG_CHEATS, "Spawn gems where you stand");
	RegAdminCmd("sm_spawngold", Command_SpawnGold, ADMFLAG_CHEATS, "Spawn gold where you stand");
	RegAdminCmd("sm_spawnbadges", Command_SpawnBadges, ADMFLAG_CHEATS, "Spawn XP badges where you stand");
	RegAdminCmd("sm_spawnxp", Command_SpawnXp, ADMFLAG_CHEATS, "Spawn an XP vial where you stand");
	RegAdminCmd("sm_spawnoddities", Command_SpawnOddities, ADMFLAG_CHEATS, "Spawn random oddities (first one where you stand)");
	RegAdminCmd("sm_spawncrumpkins", Command_SpawnCrumpkins, ADMFLAG_CHEATS, "Spawn crumpkins where you stand");
	RegAdminCmd("sm_destroydrop", Command_DestroyDrop, ADMFLAG_GENERIC, "Destroy the supply drop you are looking at");
	RegAdminCmd("sm_destroyvault", Command_DestroyVault, ADMFLAG_GENERIC, "Destroy the vault you are looking at");
}

static bool Commands_InGame(int client)
{
	if (!Titan_IsValidClient(client, false))
	{
		ReplyToCommand(client, "%sIn-game only.", TITAN_TAG_PLAIN);
		return false;
	}
	return true;
}

/** In game, and the server has room for one more entity: without it the spawners do nothing. */
static bool Commands_CanSpawn(int client)
{
	if (!Commands_InGame(client))
	{
		return false;
	}
	if (!Titan_CanSpawnEntity())
	{
		Commands_NoRoom(client);
		return false;
	}
	return true;
}

static void Commands_NoRoom(int client)
{
	Titan_PrintToChat(client, "There is no room for more entities on this server right now.");
}

/** The staff log of the website reads LogAction lines (titan-admin/log.sp). */
static void Commands_Log(int client, const char[] what)
{
	LogAction(client, -1, "\"%L\" spawned %s", client, what);
}

static bool Commands_NotFarm(int client)
{
	if (Util_IsFarmMode())
	{
		Titan_PrintToChat(client, "This cannot be spawned in this mode.");
		return false;
	}
	return true;
}

public Action Command_SupplyDrop(int client, int args)
{
	if (Commands_CanSpawn(client) && Commands_NotFarm(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		if (SupplyDrop_Launch(pos, "admin"))
		{
			Commands_Log(client, "a supply drop");
		}
		else
		{
			Commands_NoRoom(client);
		}
	}
	return Plugin_Handled;
}

public Action Command_Vault(int client, int args)
{
	if (Commands_CanSpawn(client) && Commands_NotFarm(client))
	{
		GetClientAbsOrigin(client, g_flPosVault);
		Vault_Create(g_flPosVault);
		Commands_Log(client, "a vault");
	}
	return Plugin_Handled;
}

public Action Command_SupplyChest(int client, int args)
{
	if (Commands_CanSpawn(client) && Commands_NotFarm(client))
	{
		GetClientAbsOrigin(client, g_flPosSupplyChest[0]);
		CreateTimer(0.1, Timer_SpawnSupplyChest, true);
		Commands_Log(client, "supply chests");
	}
	return Plugin_Handled;
}

static void Commands_Container(int client, int type, const char[] what)
{
	if (Commands_CanSpawn(client) && Commands_NotFarm(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		if (Container_Create(type, pos))
		{
			Commands_Log(client, what);
		}
		else
		{
			Commands_NoRoom(client);
		}
	}
}

public Action Command_TrashBag(int client, int args)
{
	Commands_Container(client, CONTAINER_TRASHBAG, "a trash bag");
	return Plugin_Handled;
}

public Action Command_CardboardBox(int client, int args)
{
	Commands_Container(client, CONTAINER_CARDBOARDBOX, "a cardboard box");
	return Plugin_Handled;
}

public Action Command_SupplyFaucet(int client, int args)
{
	if (!Commands_CanSpawn(client) || !Commands_NotFarm(client))
	{
		return Plugin_Handled;
	}
	int tier = -1;
	if (args >= 1)
	{
		tier = GetCmdArgInt(1);
		if (tier < 0 || tier >= FAUCET_TIER_COUNT)
		{
			tier = -1;
		}
	}
	GetClientAbsOrigin(client, g_flPosFaucet);
	CreateTimer(0.1, Timer_SpawnFaucet, tier >= 0 ? tier + 2 : 1);
	Commands_Log(client, "a supply faucet");
	return Plugin_Handled;
}

public Action Command_ItemDrop(int client, int args)
{
	if (Commands_CanSpawn(client) && Commands_NotFarm(client))
	{
		GetClientAbsOrigin(client, g_flPosItemDrop[0]);
		ItemDrop_Spawn(g_flPosItemDrop[0]);
		Commands_Log(client, "an item drop");
	}
	return Plugin_Handled;
}

public Action Command_SpawnGems(int client, int args)
{
	if (Commands_CanSpawn(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Floor_SpawnGems(pos, GetRandomInt(5, 10), SOURCE_DROP);
		Commands_Log(client, "gems");
	}
	return Plugin_Handled;
}

public Action Command_SpawnGold(int client, int args)
{
	if (Commands_CanSpawn(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Floor_SpawnGold(pos, GetRandomInt(5, 20), 100.0);
		Commands_Log(client, "gold");
	}
	return Plugin_Handled;
}

public Action Command_SpawnBadges(int client, int args)
{
	if (Commands_CanSpawn(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Floor_SpawnBadges(pos, GetRandomInt(5, 10), SOURCE_DROP);
		Commands_Log(client, "XP badges");
	}
	return Plugin_Handled;
}

public Action Command_SpawnXp(int client, int args)
{
	if (Commands_CanSpawn(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		pos[2] += 15.0;
		Floor_SpawnXpVial(pos, SOURCE_DROP);
		Commands_Log(client, "an XP vial");
	}
	return Plugin_Handled;
}

public Action Command_SpawnOddities(int client, int args)
{
	if (Commands_CanSpawn(client))
	{
		GetClientAbsOrigin(client, g_flPosOddity[0]);
		Oddity_SpawnRandom();
		Commands_Log(client, "oddities");
	}
	return Plugin_Handled;
}

public Action Command_SpawnCrumpkins(int client, int args)
{
	if (Commands_CanSpawn(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Floor_SpawnCrumpkins(pos, GetRandomInt(5, 10));
		Commands_Log(client, "crumpkins");
	}
	return Plugin_Handled;
}

static void Commands_Destroy(int client, const char[] prefix, const char[] what)
{
	if (!Commands_InGame(client))
	{
		return;
	}
	int target = Util_GetAimTarget(client, LOOTING_DISTANCE);
	char name[64];
	if (target > 0 && HasEntProp(target, Prop_Data, "m_iName"))
	{
		GetEntPropString(target, Prop_Data, "m_iName", name, sizeof(name));
	}
	if (StrContains(name, prefix) == -1)
	{
		char many[64];
		Titan_Plural(what, many, sizeof(many));
		Titan_PrintToChat(client, "No %s found. Tip: Look at a %s while using this command.", many, what);
		return;
	}
	SDKHooks_TakeDamage(target, client, client, 9999999.0);
	LogAction(client, -1, "\"%L\" destroyed a %s", client, what);
	Titan_PrintToChat(client, "The %s was destroyed.", what);
}

public Action Command_DestroyDrop(int client, int args)
{
	Commands_Destroy(client, "RareSpawn_SupplyDrop", "supply drop");
	return Plugin_Handled;
}

public Action Command_DestroyVault(int client, int args)
{
	Commands_Destroy(client, "RareSpawn_Vault", "vault");
	return Plugin_Handled;
}
