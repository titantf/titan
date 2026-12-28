// titan-mvm: buying a buff with !buffs (#2006, buffs.sp): who may, what it costs, and taking the cash.

/** From titan-missions: ends the no upgrades side quest. */
native void TitanMissions_BuffBought(int client, int cost);

/** What it costs the player now, 0 when this wave's limit is reached. */
int Buffs_PriceNow(int client, int item)
{
	Buffs_Load(client);
	return Buffs_Price(item, Buffs_Bought(client, item));
}

int Buffs_Bought(int client, int item)
{
	return Buffs_IsTeam(item) ? g_iBuffsTeam[item] : g_iBuffBuys[client][item];
}

/** Seconds until the team can buy again. */
int Buffs_TeamWait()
{
	return Buffs_Left(g_fBuffsNext, GetGameTime());
}

/** True when the player can buy nothing at all now, and `why` says so. */
bool Buffs_Closed(int client, char[] why, int maxlen)
{
	char key[MAX_NAME_LENGTH];
	why[0] = '\0';
	if (!Buffs_On())
	{
		strcopy(why, maxlen, g_cvBuffs.BoolValue ? "There are no buffs here: this map or mission has no upgrades." : "Buffs are switched off on this server.");
	}
	else if (!Buffs_IsBuyer(client))
	{
		Format(why, maxlen, "Only players on %s can buy buffs.", Mvm_HumanTeam() == view_as<int>(TFTeam_Blue) ? "BLU" : "RED");
	}
	else if (!Mods_WaveRunning() && !Mission_BetweenWaves())
	{
		strcopy(why, maxlen, "You can buy buffs between waves and during a wave.");
	}
	else if (!Buffs_Key(client, key, sizeof(key)))
	{
		strcopy(why, maxlen, "Steam has not signed you in yet. Try again in a moment.");
	}
	return why[0] != '\0';
}

/** True when nothing but the price stands in the way, else `why` says what does. */
bool Buffs_Allowed(int client, int item, char[] why, int maxlen)
{
	if (Buffs_Closed(client, why, maxlen))
	{
		return false;
	}
	bool wave = Mods_WaveRunning();
	if (!BuffsEffects_Can(item))
	{
		strcopy(why, maxlen, "That buff does not work on this server right now.");
	}
	else if (Buffs_PriceNow(client, item) == 0)
	{
		strcopy(why, maxlen, Buffs_IsTeam(item) ? "The team has bought that as often as a wave allows." : "You have bought that as often as a wave allows.");
	}
	else if (Buffs_IsTeam(item) && !wave)
	{
		strcopy(why, maxlen, "Team buffs are short, so they are for sale only while a wave runs.");
	}
	else if (Buffs_IsTeam(item) && Buffs_TeamWait() > 0)
	{
		FormatEx(why, maxlen, "The next team buff can be bought in %d %s.", Buffs_TeamWait(), Buffs_TeamWait() == 1 ? "second" : "seconds");
	}
	else
	{
		return BuffsEffects_Useful(client, item, why, maxlen);
	}
	return false;
}

/** Takes cash the way TF2's own shop does, so its count agrees. False: nothing was taken. */
static bool Buffs_Take(int client, int amount)
{
	int before = Buffs_Cash(client);
	if (amount <= 0 || before < amount)
	{
		return false;
	}
	char code[48];
	FormatEx(code, sizeof(code), "self.RemoveCurrency(%d)", amount);
	SetVariantString(code);
	AcceptEntityInput(client, "RunScriptCode", client, client); // runs now
	int after = Buffs_Cash(client);
	if (after != before - amount)
	{
		LogError("buffs: could not take %d from %L, %d -> %d", amount, client, before, after);
		return false;
	}
	Scale_NotUpgrade(client, amount); // the robots do not get tougher for it
	return true;
}

/** One player's share. From the first one on, the run is not compared with stock runs. */
bool Buffs_Pay(int client, int item, int amount)
{
	int before = Buffs_Cash(client);
	if (!Buffs_Take(client, amount))
	{
		return false;
	}
	char name[48];
	Buffs_Name(item, name, sizeof(name));
	LogMessage("buffs: %L bought %s (%d this wave) for %d, %d -> %d", client, name, Buffs_Bought(client, item) + 1, amount, before, Buffs_Cash(client));
	g_bBuffsRun = true;
	WaveAfk_Touch(client);
	if (GetFeatureStatus(FeatureType_Native, "TitanMissions_BuffBought") == FeatureStatus_Available)
	{
		TitanMissions_BuffBought(client, amount);
	}
	return true;
}

/** It was paid for: count it and make it work. */
void Buffs_Give(int client, int item)
{
	if (Buffs_IsTeam(item))
	{
		g_iBuffsTeam[item]++;
		g_fBuffsNext = GetGameTime() + BUFFS_TEAM_WAIT;
		BuffsEffects_Team(client, item);
		return;
	}
	g_iBuffBuys[client][item]++;
	if (item < BUFFS_SELF)
	{
		if (!Buffs_HasAny(client))
		{
			g_iBuffLevel[client][BUFFS_CLASS] = view_as<int>(TF2_GetPlayerClass(client));
		}
		g_iBuffLevel[client][item]++;
		BuffsEffects_Apply(client);
		BuffsEffects_CheckHooks();
	}
	else
	{
		BuffsEffects_Repair(client);
	}
	Buffs_Save(client);
}

/** One player buys it alone. Says in chat what happened. */
bool Buffs_Buy(int client, int item)
{
	char why[BUFFS_WHY_LEN], name[48], price[16];
	if (!Buffs_Allowed(client, item, why, sizeof(why)))
	{
		Titan_PrintToChat(client, "%s", why);
		return false;
	}
	int cost = Buffs_PriceNow(client, item);
	Buffs_Name(item, name, sizeof(name));
	Titan_FormatNumber(cost, price, sizeof(price));
	if (Buffs_Cash(client) < cost)
	{
		Titan_PrintToChat(client, "%s costs $%s, and you do not have that much.", name, price);
		return false;
	}
	if (!Buffs_Pay(client, item, cost))
	{
		Titan_PrintToChat(client, "That did not work, and you were not charged. Please try again.");
		return false;
	}
	if (Buffs_IsTeam(item))
	{
		BuffsMenu_EndPot("Somebody bought a team buff alone. What you put in was not taken.");
		char buyer[MAX_NAME_LENGTH];
		Titan_CleanClientName(client, buyer, sizeof(buyer));
		Titan_PrintToChatAll("%s bought %s%s%s for the team ($%s, !buffs).", buyer, TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT, price);
	}
	else if (item == BUFFS_REPAIR)
	{
		Titan_PrintToChat(client, "Your buildings are repaired and refilled for $%s.", price);
	}
	else
	{
		Titan_PrintToChat(client, "%s%s%s bought for $%s. It lasts until the wave ends or you change class.", TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT, price);
	}
	Buffs_Give(client, item);
	return true;
}
