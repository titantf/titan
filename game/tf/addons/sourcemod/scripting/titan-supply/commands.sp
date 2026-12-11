// Admin commands (legacy titan/admin/command.sp rows of the supply features).
// sm_spawncoins is gone: the legacy coin spawner was already a no-op.

void Commands_Register()
{
	RegAdminCmd("sm_supplydrop", Command_SupplyDrop, ADMFLAG_ROOT, "Spawn a supply drop where you stand");
	RegAdminCmd("sm_vault", Command_Vault, ADMFLAG_ROOT, "Spawn a vault where you stand");
	RegAdminCmd("sm_supplychest", Command_SupplyChest, ADMFLAG_ROOT, "Spawn supply chests (first one where you stand)");
	RegAdminCmd("sm_supplyfaucet", Command_SupplyFaucet, ADMFLAG_ROOT, "sm_supplyfaucet [tier 0-7] - spawn a supply faucet where you stand (tier honoured on dev servers)");
	RegAdminCmd("sm_itemdrop", Command_ItemDrop, ADMFLAG_ROOT, "Spawn an item drop box where you stand");
	RegAdminCmd("sm_spawngems", Command_SpawnGems, ADMFLAG_ROOT, "Spawn gems where you stand");
	RegAdminCmd("sm_spawngold", Command_SpawnGold, ADMFLAG_ROOT, "Spawn gold where you stand");
	RegAdminCmd("sm_spawnbadges", Command_SpawnBadges, ADMFLAG_ROOT, "Spawn XP badges where you stand");
	RegAdminCmd("sm_spawnxp", Command_SpawnXp, ADMFLAG_ROOT, "Spawn an XP vial where you stand");
	RegAdminCmd("sm_spawnoddities", Command_SpawnOddities, ADMFLAG_ROOT, "Spawn random oddities (first one where you stand)");
	RegAdminCmd("sm_spawncrumpkins", Command_SpawnCrumpkins, ADMFLAG_ROOT, "Spawn crumpkins where you stand");
	RegAdminCmd("sm_destroydrop", Command_DestroyDrop, ADMFLAG_GENERIC, "Destroy the supply drop you are looking at");
	RegAdminCmd("sm_destroyvault", Command_DestroyVault, ADMFLAG_GENERIC, "Destroy the vault you are looking at");
}

static bool Commands_InGame(int client)
{
	if (!Titan_IsValidClient(client, false))
	{
		ReplyToCommand(client, "[Titan] In-game only.");
		return false;
	}
	return true;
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
	if (Commands_InGame(client) && Commands_NotFarm(client))
	{
		GetClientAbsOrigin(client, g_flPosSupplyDrop);
		CreateTimer(0.1, Timer_SpawnSupplyDrop, true);
	}
	return Plugin_Handled;
}

public Action Command_Vault(int client, int args)
{
	if (Commands_InGame(client) && Commands_NotFarm(client))
	{
		GetClientAbsOrigin(client, g_flPosVault);
		Vault_Create(g_flPosVault);
	}
	return Plugin_Handled;
}

public Action Command_SupplyChest(int client, int args)
{
	if (Commands_InGame(client) && Commands_NotFarm(client))
	{
		GetClientAbsOrigin(client, g_flPosSupplyChest[0]);
		CreateTimer(0.1, Timer_SpawnSupplyChest, true);
	}
	return Plugin_Handled;
}

public Action Command_SupplyFaucet(int client, int args)
{
	if (!Commands_InGame(client) || !Commands_NotFarm(client))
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
	return Plugin_Handled;
}

public Action Command_ItemDrop(int client, int args)
{
	if (Commands_InGame(client) && Commands_NotFarm(client))
	{
		GetClientAbsOrigin(client, g_flPosItemDrop[0]);
		ItemDrop_Spawn(g_flPosItemDrop[0]);
	}
	return Plugin_Handled;
}

public Action Command_SpawnGems(int client, int args)
{
	if (Commands_InGame(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Floor_SpawnGems(pos, GetRandomInt(5, 10), SOURCE_DROP);
	}
	return Plugin_Handled;
}

public Action Command_SpawnGold(int client, int args)
{
	if (Commands_InGame(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Floor_SpawnGold(pos, GetRandomInt(5, 20), 100.0);
	}
	return Plugin_Handled;
}

public Action Command_SpawnBadges(int client, int args)
{
	if (Commands_InGame(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Floor_SpawnBadges(pos, GetRandomInt(5, 10), SOURCE_DROP);
	}
	return Plugin_Handled;
}

public Action Command_SpawnXp(int client, int args)
{
	if (Commands_InGame(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		pos[2] += 15.0;
		Floor_SpawnXpVial(pos, SOURCE_DROP);
	}
	return Plugin_Handled;
}

public Action Command_SpawnOddities(int client, int args)
{
	if (Commands_InGame(client))
	{
		GetClientAbsOrigin(client, g_flPosOddity[0]);
		Oddity_SpawnRandom();
	}
	return Plugin_Handled;
}

public Action Command_SpawnCrumpkins(int client, int args)
{
	if (Commands_InGame(client))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Floor_SpawnCrumpkins(pos, GetRandomInt(5, 10));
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
		Titan_PrintToChat(client, "No %ss found. Tip: Look at a %s while using this command.", what, what);
		return;
	}
	SDKHooks_TakeDamage(target, client, client, 9999999.0);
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
