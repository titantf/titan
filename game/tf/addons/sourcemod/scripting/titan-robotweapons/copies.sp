// titan-robotweapons: the weapons on this map that are in a Titan inventory,
// and their wear there (#1599; the rules are copy-rules.sp). A weapon points to
// its record by the record's own number (RobotWeaponItem.copy), so a weapon
// that was just kept wears from the first shot, also while the site still has
// to answer with the inventory id. The wear is saved at the end of a wave, on a
// death, a drop and when the player leaves, and at once when it breaks. Only a
// break says `broken`: the site then takes the weapon out of the inventory,
// once. A copy another player fights with never changes its owner's.
//
// Log lines (grep "robot weapon wear"):
//   robot weapon wear: [U:1:<account>] copy <id> has <left>/<max> left
//   robot weapon wear: [U:1:<account>] copy <id> broke and leaves the inventory

static ArrayList s_hCopies;
static int s_iCopySerial;

void Copies_Start()
{
	s_hCopies = new ArrayList(sizeof(RobotWeaponCopy));
	HookEventEx("mvm_wave_complete", Copies_OnWaveEnd, EventHookMode_PostNoCopy);
	HookEventEx("mvm_wave_failed", Copies_OnWaveEnd, EventHookMode_PostNoCopy);
	HookEventEx("mvm_mission_complete", Copies_OnWaveEnd, EventHookMode_PostNoCopy);
}

/** Map start, not map end: titan-api says who leaves (their last wear) around the map end. */
void Copies_Reset()
{
	s_hCopies.Clear();
}

/**
 * The record of a copy, a new one unless `id` has one: `left` of `max`
 * durability, 0 of 0 for a weapon that never wears. `id` is "" for a weapon the
 * site was only just asked to keep (Copies_OnKept). Returns its number.
 */
int Copies_Open(int account, const char[] id, int left, int max)
{
	RobotWeaponCopy copy;
	for (int i = 0; id[0] != '\0' && i < s_hCopies.Length; i++)
	{
		s_hCopies.GetArray(i, copy, sizeof(copy));
		if (StrEqual(copy.id, id))
		{
			copy.account = account; // it may have been traded meanwhile
			RobotCopy_Merge(copy, left);
			s_hCopies.SetArray(i, copy, sizeof(copy));
			return copy.serial;
		}
	}
	RobotCopy_Open(copy, ++s_iCopySerial, account, id, left, max);
	s_hCopies.PushArray(copy, sizeof(copy));
	return copy.serial;
}

/** The site was not asked to keep the weapon after all. */
void Copies_Close(int serial)
{
	int index = s_hCopies.FindValue(serial, RobotWeaponCopy::serial);
	if (index != -1)
	{
		s_hCopies.Erase(index);
	}
}

/** The site kept the weapon (`inventoryId`), or did not (""). A number of an earlier map finds nothing. */
public void Copies_OnKept(int serial, const char[] inventoryId)
{
	int index = s_hCopies.FindValue(serial, RobotWeaponCopy::serial);
	if (index == -1 || inventoryId[0] == '\0')
	{
		return;
	}
	RobotWeaponCopy copy;
	s_hCopies.GetArray(index, copy, sizeof(copy));
	strcopy(copy.id, sizeof(RobotWeaponCopy::id), inventoryId);
	s_hCopies.SetArray(index, copy, sizeof(copy));
	int client = Copies_ClientOf(copy.account);
	if (client == 0)
	{
		return;
	}
	if (RobotCopy_IsBroken(copy))
	{
		Copies_Report(client); // it broke while the site was answering
		Titan_PrintPlain(client, "It broke meanwhile, so it leaves your Titan inventory again.");
	}
	else if (copy.max > 0)
	{
		Titan_PrintPlain(client, "Its wear is saved there too. When it breaks, it leaves your Titan inventory.");
	}
}

/** The player owns the copy and it is in their inventory. */
bool Copies_IsSaved(int client, int serial)
{
	RobotWeaponCopy copy;
	return Copies_Get(serial, copy) && copy.id[0] != '\0' && copy.account == GetSteamAccountID(client);
}

/** What the player has left of `item`: its record's number, else the item's own. */
int Copies_Left(int client, const RobotWeaponItem item)
{
	RobotWeaponCopy copy;
	return Copies_Get(item.copy, copy) ? RobotCopy_Left(copy, GetSteamAccountID(client)) : item.durability;
}

/** The owner wore this copy out on this map. */
bool Copies_IsBroken(int serial)
{
	RobotWeaponCopy copy;
	return Copies_Get(serial, copy) && RobotCopy_IsBroken(copy);
}

/** The player's `item` wears by `amount`. Returns what is left of it, 0 = it breaks. */
int Copies_Wear(int client, const RobotWeaponItem item, int amount)
{
	int index = item.copy == 0 ? -1 : s_hCopies.FindValue(item.copy, RobotWeaponCopy::serial);
	if (index == -1)
	{
		return item.durability > amount ? item.durability - amount : 0;
	}
	RobotWeaponCopy copy;
	s_hCopies.GetArray(index, copy, sizeof(copy));
	int left = RobotCopy_Wear(copy, GetSteamAccountID(client), amount);
	s_hCopies.SetArray(index, copy, sizeof(copy));
	return left;
}

static bool Copies_Get(int serial, RobotWeaponCopy copy)
{
	int index = serial == 0 ? -1 : s_hCopies.FindValue(serial, RobotWeaponCopy::serial);
	if (index == -1)
	{
		return false;
	}
	s_hCopies.GetArray(index, copy, sizeof(copy));
	return true;
}

/* -------------------------------- saving it ------------------------------- */

/** Save the wear of the player's own copies that wore since the last time. */
void Copies_Report(int client)
{
	int account = RobotWeapons_IsHuman(client) ? GetSteamAccountID(client) : 0;
	if (!g_bApi || account == 0)
	{
		return;
	}
	RobotWeaponCopy copy;
	for (int i = 0; i < s_hCopies.Length; i++)
	{
		s_hCopies.GetArray(i, copy, sizeof(copy));
		if (copy.account != account || !RobotCopy_IsDue(copy) || !Copies_Send(client, copy))
		{
			continue;
		}
		copy.saved = copy.left;
		s_hCopies.SetArray(i, copy, sizeof(copy));
		if (RobotCopy_IsBroken(copy))
		{
			LogMessage("robot weapon wear: [U:1:%d] copy %s broke and leaves the inventory", account, copy.id);
		}
		else
		{
			LogMessage("robot weapon wear: [U:1:%d] copy %s has %d/%d left", account, copy.id, copy.left, copy.max);
		}
	}
}

void Copies_ReportAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Copies_Report(client);
	}
}

/** False when titan-api did not take it: the next moment to save tries again. */
static bool Copies_Send(int client, const RobotWeaponCopy copy)
{
	JSONObject payload = new JSONObject();
	payload.SetBool("broken", RobotCopy_IsBroken(copy));
	payload.SetInt("durability", copy.left);
	payload.SetString("inventoryId", copy.id);
	bool sent = TitanAPI_Emit(client, TITAN_EV_ITEMS_WEAPON_WEAR, payload, TITAN_EV_ITEMS_WEAPON_WEAR_FLAGS);
	delete payload;
	return sent;
}

public void Copies_OnWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	Copies_ReportAll();
}

/** The player leaves, or the map does: the last chance to save. */
public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Copies_Report(client);
}

static int Copies_ClientOf(int account)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (RobotWeapons_IsHuman(client) && GetSteamAccountID(client) == account)
		{
			return client;
		}
	}
	return 0;
}
