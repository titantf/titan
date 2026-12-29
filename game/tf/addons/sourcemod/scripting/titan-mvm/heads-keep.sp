// titan-mvm: a head on the ground (heads.sp) becomes an item of the player who walked over it, and
// how many robot heads each player kept this mission. A boss head (heads-bosses.sp) stays on the
// ground until the site said yes: it takes a few a day from one player, then the next one may have it.

#define HEADS_KEEP_GAP 10.5   // the API takes 6 heads a minute from one player

/** Saves the head of `slot` in the player's Titan inventory. False: titan-api did not take it, the head stays. */
bool Heads_Keep(int client, int slot)
{
	g_fHeadsNext[client] = GetGameTime() + HEADS_KEEP_GAP;
	return Heads_Send(client, g_iHeadClass[slot], g_iHeadSize[slot], g_sHeadKey[slot], g_iHeadRef[slot]);
}

/** `key` is the boss of a boss head, `ref` the head on the ground: none goes straight into the inventory. */
bool Heads_Send(int client, int class, int size, const char[] key, int ref)
{
	int account = GetSteamAccountID(client);
	bool boss = BossHead_Is(size);
	char id[16];
	Heads_SizeId(size, id, sizeof(id));
	JSONObject payload = new JSONObject();
	payload.SetInt("classType", class);
	payload.SetString("size", id);
	if (boss)
	{
		payload.SetString("boss", key);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(account);
	pack.WriteCell(boss);
	pack.WriteCell(boss ? ref : INVALID_ENT_REFERENCE);
	bool sent = TitanAPI_EmitWithCallback(client, TITAN_EV_ITEMS_HEAD_KEEP, payload, TITAN_EV_ITEMS_HEAD_KEEP_FLAGS, Heads_OnKept, pack);
	delete payload;
	if (!sent)
	{
		delete pack;
		return false;
	}
	if (!boss)
	{
		Heads_AddKept(account, 1);
	}
	EmitSoundToClient(client, HEADS_SOUND_PICKUP);
	return true;
}

/** The site's answer: the head is in the player's inventory, or not and why. */
public void Heads_OnKept(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int account = pack.ReadCell();
	bool boss = pack.ReadCell();
	int bossRef = pack.ReadCell();
	delete pack;
	bool ground = bossRef != INVALID_ENT_REFERENCE; // a boss head somebody walked over
	bool kept = status == TitanEvent_Applied || status == TitanEvent_Duplicate, later = StrEqual(code, TITAN_FOUND_LATER_CODE);
	char copy[32], title[96], quality[32];
	strcopy(title, sizeof(title), boss ? "Boss Head" : "Robot Head");
	if (result != null)
	{
		if (result.HasKey("inventoryId") && !result.IsNull("inventoryId"))
		{
			result.GetString("inventoryId", copy, sizeof(copy));
		}
		if (result.HasKey("name") && !result.IsNull("name"))
		{
			result.GetString("name", title, sizeof(title));
		}
		if (result.HasKey("quality") && !result.IsNull("quality"))
		{
			result.GetString("quality", quality, sizeof(quality));
		}
	}
	if (kept)
	{
		LogMessage("titan-mvm: %s head of [U:1:%d]: \"%s\" is in the Titan inventory (copy %s)", boss ? "boss" : "robot", account, title, copy);
	}
	else
	{
		if (!boss)
		{
			Heads_AddKept(account, later ? 0 : -1);
		}
		LogMessage("titan-mvm: %s head of [U:1:%d] was %s, status %d code %s", boss ? "boss" : "robot", account, later ? "held for later" : "not saved", status, code[0] != '\0' ? code : "-");
	}
	bool full = boss && StrEqual(code, "DAILY_LIMIT"), unknown = boss && !kept && BossHead_Unknown(code);
	if (unknown)
	{
		BossHeads_Stop();
	}
	else if (ground)
	{
		Heads_Answered(bossRef, kept || later);
	}
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	if (full)
	{
		BossHeads_SetFull(client);
		Titan_PrintPlain(client, "You have all the boss heads you can take today.%s", ground ? " This one is for the others." : "");
		return;
	}
	if (unknown)
	{
		if (ground)
		{
			Titan_PrintPlain(client, "Boss heads cannot be kept yet. They start after the next update of titan.tf.");
		}
		return;
	}
	if (!kept)
	{
		Titan_PrintPlain(client, later ? "The %s head comes into your Titan inventory a bit later, as this server has given out all it can for now." : "The %s head could not be saved in your Titan inventory.", boss ? "boss" : "robot");
		return;
	}
	char painted[TITAN_PAINTED_BYTES];
	TitanRarity_PaintNamed(quality, title, "\x05", painted, sizeof(painted));
	if (boss)
	{
		char who[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, who, sizeof(who));
		Titan_PrintNamed(0, "\x01%s%s %s the %s%s", TITAN_COLOR_DEFAULT, who, ground ? "took" : "got", painted, TITAN_COLOR_DEFAULT);
	}
	Titan_PrintPlain(client, "%s is in your Titan inventory now.", painted);
}

// ---- robot heads kept this mission ----

int Heads_Kept(int account)
{
	char key[16];
	IntToString(account, key, sizeof(key));
	int count = 0;
	g_hHeadsKept.GetValue(key, count);
	return count;
}

static void Heads_AddKept(int account, int change)
{
	char key[16];
	IntToString(account, key, sizeof(key));
	int count = Heads_Kept(account) + change;
	g_hHeadsKept.SetValue(key, count < 0 ? 0 : count);
}

void Heads_ForgetKept()
{
	g_hHeadsKept.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bHeadsFullTold[client] = false;
		g_fHeadsNext[client] = 0.0;
	}
}
