// titan-mvm: the credits each defender has in upgrades this mission, for the progress part of the robot
// scaling (#139, scale.sp). Used by scale.sp.
//
// Spend is a drop in a defender's cash (upgrades, canteens, buybacks), sampled each second.
//   a refund or a sold upgrade   takes off what it gave back, so buying again counts once (#2710)
//   a lost wave                  puts it back to the wave start, as TF2 does with upgrades and cash
//   a jump to another wave       keeps it: TF2 keeps the upgrades (#2711)
//   another mission or a restart starts at 0
//   a player who leaves          has theirs again when they come back: TF2 keeps their upgrades

static int s_iSpendUser[MAXPLAYERS + 1];      // userid the spend below belongs to
static int s_iSpend[MAXPLAYERS + 1];          // credits spent this mission
static int s_iSpendWave[MAXPLAYERS + 1];      // ... at the wave start
static int s_iSpendCash[MAXPLAYERS + 1] = { -1, ... };  // cash at the last sample, -1 none
static StringMap s_hSpendKept;                // account id: spend and spend at the wave start, also of who left

/** From Scale_Init. */
void ScaleSpend_Init()
{
	s_hSpendKept = new StringMap();
	HookEvent("mvm_wave_failed", Event_SpendFailed, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Event_SpendReset, EventHookMode_PostNoCopy);
}

/** Credits spent this mission, on average over the human defenders now on RED. */
int ScaleSpend_Average()
{
	int total = 0;
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red))
		{
			count++;
			if (s_iSpendUser[client] == GetClientUserId(client))
			{
				total = Cash_Sum(total, s_iSpend[client]);
			}
		}
	}
	return count == 0 ? 0 : total / count;
}

/** Remember the player's spend for when they leave and come back. */
static void ScaleSpend_Keep(int client)
{
	int account = GetSteamAccountID(client);
	if (account == 0)
	{
		return;
	}
	char key[16];
	IntToString(account, key, sizeof(key));
	int kept[2];
	kept[0] = s_iSpend[client];
	kept[1] = s_iSpendWave[client];
	s_hSpendKept.SetArray(key, kept, sizeof(kept));
}

/** The spend of a player who was here before in this mission, 0 for a new one. */
static void ScaleSpend_Load(int client)
{
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	int kept[2];
	s_hSpendKept.GetArray(key, kept, sizeof(kept));
	s_iSpend[client] = kept[0];
	s_iSpendWave[client] = kept[1];
}

/** Everyone remembered: the wave start becomes what they have now (`failed` false), or the other way round. */
static void ScaleSpend_KeptWave(bool failed)
{
	StringMapSnapshot accounts = s_hSpendKept.Snapshot();
	char key[16];
	int kept[2];
	for (int i = 0; i < accounts.Length; i++)
	{
		accounts.GetKey(i, key, sizeof(key));
		s_hSpendKept.GetArray(key, kept, sizeof(kept));
		if (failed)
		{
			kept[0] = kept[1];
		}
		else
		{
			kept[1] = kept[0];
		}
		s_hSpendKept.SetArray(key, kept, sizeof(kept));
	}
	delete accounts;
}

/** Add each defender's cash drop since the last sample to their spend (a new player starts at 0). */
void ScaleSpend_Sample()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mvm_IsHuman(client) || GetClientTeam(client) != view_as<int>(TFTeam_Red))
		{
			continue;
		}
		int userid = GetClientUserId(client);
		int cash = GetEntProp(client, Prop_Send, "m_nCurrency");
		if (s_iSpendUser[client] != userid)
		{
			s_iSpendUser[client] = userid;
			ScaleSpend_Load(client);
		}
		else if (s_iSpendCash[client] > cash)
		{
			s_iSpend[client] = Cash_Sum(s_iSpend[client], s_iSpendCash[client] - cash);
			ScaleSpend_Keep(client);
		}
		s_iSpendCash[client] = cash;
	}
}

/** A wave starts, or TF2 saves where the team is: a lost wave goes back to here. */
void ScaleSpend_Checkpoint()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iSpendWave[client] = s_iSpend[client];
	}
	ScaleSpend_KeptWave(false);
}

/**
 * A refund, a sold upgrade or a class change set the player's cash from `before` to `after`. TF2 takes the
 * upgrades out of the checkpoint too, so a lost wave does not bring the spend back.
 */
void ScaleSpend_OnRefund(int client, int before, int after)
{
	if (after <= before || s_iSpendCash[client] == -1 || s_iSpendUser[client] != GetClientUserId(client))
	{
		return;
	}
	if (s_iSpendCash[client] > before)
	{
		// Bought since the last sample.
		s_iSpend[client] = Cash_Sum(s_iSpend[client], s_iSpendCash[client] - before);
	}
	s_iSpend[client] = Scale_SpentAfter(s_iSpend[client], after - before);
	if (s_iSpendWave[client] > s_iSpend[client])
	{
		s_iSpendWave[client] = s_iSpend[client];
	}
	s_iSpendCash[client] = after;
	ScaleSpend_Keep(client);
}

/** A failed wave: TF2 puts upgrades and cash back to the wave start, so does the spend. A jump sends this too. */
public void Event_SpendFailed(Event event, const char[] name, bool dontBroadcast)
{
	if (CashCarry_Jumping())
	{
		ScaleSpend_Sample();
		ScaleSpend_Checkpoint();
	}
	for (int client = 0; client <= MaxClients; client++)
	{
		s_iSpend[client] = s_iSpendWave[client];
		s_iSpendCash[client] = -1;
	}
	ScaleSpend_KeptWave(true);
}

/** mvm_reset_stats: the mission restarted or changed, or a jump to another wave. */
public void Event_SpendReset(Event event, const char[] name, bool dontBroadcast)
{
	if (!CashCarry_Jumping())
	{
		ScaleSpend_Forget();
	}
}

void ScaleSpend_Forget()
{
	if (s_hSpendKept != null)
	{
		s_hSpendKept.Clear();
	}
	for (int client = 0; client <= MaxClients; client++)
	{
		s_iSpendUser[client] = 0;
		s_iSpend[client] = 0;
		s_iSpendWave[client] = 0;
		s_iSpendCash[client] = -1;
	}
}

/** Cash that went to something else than an upgrade (buffs.sp): the next sample does not count it as spent on one. */
void Scale_NotUpgrade(int client, int amount)
{
	if (s_iSpendCash[client] != -1)
	{
		s_iSpendCash[client] = amount > s_iSpendCash[client] ? -1 : s_iSpendCash[client] - amount;
	}
}
