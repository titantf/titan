// titan-robotweapons: a weapon out of a player's Titan inventory that lies on the
// ground or is in another player's hands (#7016). It stays its owner's: who takes it
// borrows it until they drop it, die, change class or leave, and wears the owner's
// copy (copy-rules.sp). Nothing of this is stored: a copy is out while it lies there
// (drop.sp) or somebody else holds it (hold.sp), and the loadout does not give a copy
// that is out (Loadout_Pick), so there is only ever one.
//
// The owner has it back:
//   - with the pickup key at it, for them alone also on the other side;
//   - at their next spawn or resupply locker, when it is in their loadout and lies on
//     the ground (not at a resupply that an upgrade or a drop causes);
//   - with !dropweapon or the Weapons menu, out of another player's hands too;
//   - when its time on the ground is over, or they or the borrower leave.
// Then the next resupply brings it, or it is in their inventory.
//
// Log lines (grep "robot weapon"):
//   robot weapon dropped by "<player>": <name>, durability <left>/<max>, owner [U:1:<account>], name over it yes
//   robot weapon borrowed by "<player>": <name>, owner [U:1:<account>]
//   robot weapon given back: <name>, owner [U:1:<account>], <where it is now>

/* The player's next kit is a spawn or a resupply locker: what of theirs lies on the ground comes with it. */
static bool s_bBring[MAXPLAYERS + 1];
/* They were told that their loadout weapons can be dropped: once, not on every map. */
static bool s_bLendHinted[MAXPLAYERS + 1];
static Cookie s_hLendCookie;

void Lend_Start()
{
	LendOut_Start();
	if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available)
	{
		s_hLendCookie = new Cookie("titan_drop_hint", "You were told that loadout weapons can be dropped", CookieAccess_Private);
	}
	HookEvent("player_death", Lend_OnLife);
	HookEvent("player_spawn", Lend_OnLife);
	HookEntityOutput("func_regenerate", "OnStartTouch", Lend_OnLocker);
	HookEntityOutput("func_regenerate", "OnEndTouch", Lend_OnLocker);
}

void Lend_Forget(int client)
{
	s_bBring[client] = false;
	s_bLendHinted[client] = false;
}

/* ------------------------------- whose it is ------------------------------ */

/** The Steam account whose inventory has `item`, 0 = nobody's. */
int Lend_OwnerOf(const RobotWeaponItem item)
{
	int account = Copies_Account(item.copy);
	return account != 0 || item.keptBy == TITAN_FOUND_NEVER_KEPT ? account : item.keptBy;
}

/** The player has `item` in their hands, and it is in another player's inventory. */
bool Lend_IsBorrowed(int client, const RobotWeaponItem item)
{
	return RobotCopy_IsBorrowed(Lend_OwnerOf(item), GetSteamAccountID(client));
}

/** The owner's name; "another player" when they are not here. */
static void Lend_OwnerName(const RobotWeaponItem item, char[] name, int maxlen)
{
	int owner = Copies_ClientOf(Lend_OwnerOf(item));
	if (owner == 0)
	{
		strcopy(name, maxlen, "another player");
		return;
	}
	char full[MAX_NAME_LENGTH];
	GetClientName(owner, full, sizeof(full));
	TitanMenu_Fit(name, maxlen, full, 20);
}

/* ------------------------------ what is said ------------------------------ */

/** The marker over a weapon on the ground says whose it is. False for nobody's. */
bool Lend_GroundText(const RobotWeaponItem item, const char[] rarity, const char[] className, char[] text, int maxlen)
{
	if (Lend_OwnerOf(item) == 0)
	{
		return false;
	}
	char name[64];
	Lend_OwnerName(item, name, sizeof(name));
	Format(text, maxlen, "%s weapon of %s (%s)", rarity, name, className);
	return true;
}

/** Chat for who can take the player's weapon `name` let go of. False when it is nobody's yet: the first to take it keeps it. */
bool Lend_Announce(int client, const RobotWeaponItem item, const char[] name, const char[] painted, const char[] className)
{
	int owner = Lend_OwnerOf(item);
	if (owner == 0)
	{
		return false;
	}
	if (owner == GetSteamAccountID(client))
	{
		Titan_PrintNamed(client, "\x01%s\x01 dropped your %s. Take it back with your pickup key (H) or \x05!dropweapon\x01.", name, painted);
		return true;
	}
	Titan_PrintNamed(client, "\x01%s\x01 dropped %s. Any \x05%s\x01 can borrow it with the pickup key (H); it stays its owner's.", name, painted, className);
	return true;
}

/** The player took another player's weapon. */
void Lend_OnTaken(int client, const RobotWeaponItem item)
{
	char name[64], styled[TITAN_CHAT_NAME_BYTES], painted[TITAN_PAINTED_BYTES];
	int owner = Copies_ClientOf(Lend_OwnerOf(item));
	Lend_OwnerName(item, name, sizeof(name));
	TitanRarity_Paint(item.rarity, item.title, painted, sizeof(painted));
	if (owner != 0)
	{
		TitanChat_StyledName(owner, styled, sizeof(styled), "\x05");
	}
	else
	{
		FormatEx(styled, sizeof(styled), "\x05%s", name);
	}
	Titan_PrintPlain(client, "You borrow %s from %s\x01. Use it until you drop it, die or leave; then they have it back.", painted, styled);
	Titan_FitHint(client, "borrowed weapon", FIT_NAME ... "\nborrowed from %s until you drop it, die or leave", item.title, name);
	if (owner != 0)
	{
		TitanChat_StyledName(client, styled, sizeof(styled), "\x05");
		Titan_PrintNamed(owner, "%s\x01 borrows your %s. Want it back? Type \x05!dropweapon\x01.", styled, painted);
	}
	LogMessage("robot weapon borrowed by \"%L\": %s, owner [U:1:%d]", client, item.title, Lend_OwnerOf(item));
}

/** They have a weapon of their Titan loadout: once, that it can be dropped, and with which key. */
void Lend_Hint(int client)
{
	if (s_bLendHinted[client])
	{
		return;
	}
	if (s_hLendCookie != null)
	{
		if (!AreClientCookiesCached(client))
		{
			return; // the next kit knows
		}
		char told[4];
		s_hLendCookie.Get(client, told, sizeof(told));
		s_bLendHinted[client] = told[0] != '\0';
		if (s_bLendHinted[client])
		{
			return;
		}
		s_hLendCookie.Set(client, "1");
	}
	s_bLendHinted[client] = true;
	TitanLetGo_HintLoadout(client);
}

/* ------------------------------- it goes home ------------------------------ */

/** The player let go of `item`, which lies on the ground now: the one in the inventory is that one. */
void Lend_OnDropped(int client, const RobotWeaponItem item)
{
	s_bBring[client] = false;
	if (Lend_OwnerOf(item) == GetSteamAccountID(client))
	{
		Copies_Lend(item.copy);
	}
}

/** The borrowed weapon of `slot` leaves the player's hands at once; in the next frame they have their own again. */
void Lend_GiveBack(int client, int slot, const char[] why)
{
	int at = TitanFound_At(client, slot);
	char name[64], painted[TITAN_PAINTED_BYTES];
	Lend_OwnerName(g_Held[at], name, sizeof(name));
	TitanRarity_Paint(g_Held[at].rarity, g_Held[at].title, painted, sizeof(painted));
	Titan_PrintPlain(client, "%s is back with \x05%s\x01: %s.", painted, name, why);
	int weapon = Hold_Weapon(client, slot);
	Hold_ForgetSlot(client, slot);
	if (weapon == -1 || !IsPlayerAlive(client))
	{
		return;
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(EntIndexToEntRef(weapon));
	RequestFrame(Lend_OwnBackFrame, pack);
}

/** Not in the middle of a shot (as LetGo_DropFrame). */
public void Lend_OwnBackFrame(any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int weapon = EntRefToEntIndex(pack.ReadCell());
	delete pack;
	if (client != 0 && weapon != INVALID_ENT_REFERENCE)
	{
		Hold_Restore(client, weapon, false);
	}
}

/** The borrower wore it down to the last bit (Hold_Break, a frame after the shot): it does not break, its owner has it. */
void Lend_OnWornOut(int client, int slot)
{
	Lend_GiveBack(client, slot, "it is nearly worn out");
}

/** With a kit: what the player borrowed for another class is home. */
void Lend_OnKit(int client)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (Hold_Has(client, slot) && !Hold_Fits(client, slot) && Lend_IsBorrowed(client, g_Held[TitanFound_At(client, slot)]))
		{
			Lend_GiveBack(client, slot, "you changed class");
		}
	}
}

/** The player leaves: what others have of theirs goes off the ground and out of their hands. */
void Lend_OnOwnerGone(int client)
{
	int account = RobotWeapons_IsHuman(client) ? GetSteamAccountID(client) : 0;
	if (account == 0)
	{
		return;
	}
	RobotWeaponItem item;
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (Drop_Get(i, item) && Lend_OwnerOf(item) == account)
		{
			Drop_Clear(i);
		}
	}
	for (int other = 1; other <= MaxClients; other++)
	{
		for (int slot = 0; other != client && slot < TITAN_FOUND_SLOTS; slot++)
		{
			if (Hold_Has(other, slot) && Lend_OwnerOf(g_Held[TitanFound_At(other, slot)]) == account)
			{
				Lend_GiveBack(other, slot, "they left the server");
			}
		}
	}
	Lend_Sync(); // now: in the next frame they are gone
}

/** Custom weapons went off here (a mode of its own): everything a player owns is home. */
void Lend_AllHome()
{
	RobotWeaponItem item;
	for (int i = 0; i < ROBOTWEAPON_DROPS_MAX; i++)
	{
		if (Drop_Get(i, item) && Lend_OwnerOf(item) != 0)
		{
			Drop_Clear(i);
		}
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
		{
			if (Hold_Has(client, slot) && Lend_IsBorrowed(client, g_Held[TitanFound_At(client, slot)]))
			{
				Lend_GiveBack(client, slot, "custom weapons are off here now");
			}
		}
	}
}

/* ------------------------- it comes with the next kit ----------------------- */

public void Lend_OnLife(Event event, const char[] name, bool dontBroadcast)
{
	s_bBring[GetClientOfUserId(event.GetInt("userid"))] = true;
}

public void Lend_OnLocker(const char[] output, int caller, int activator, float delay)
{
	if (activator > 0 && activator <= MaxClients && IsClientInGame(activator) && IsPlayerAlive(activator))
	{
		s_bBring[activator] = StrEqual(output, "OnStartTouch");
	}
}

/**
 * TF2 hands the player a kit at a spawn or a resupply locker: a weapon of their
 * loadout that nobody took goes off the ground, so they get it with this kit.
 */
void Lend_Bring(int client)
{
	if (!s_bBring[client] || !RobotWeapons_IsHuman(client) || !IsPlayerAlive(client) || !Loadout_Active() || Pvp_Off() != PvpOff_None)
	{
		return;
	}
	RobotWeaponItem item;
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		if (Hold_Fits(client, slot) || Own_Has(client, slot) || !Loadout_Find(client, slot, item))
		{
			continue;
		}
		int drop = Drop_OfCopy(item.copy);
		if (drop != -1)
		{
			Drop_Clear(drop);
		}
	}
}

/** The kit is theirs: the next one counts again after another spawn or locker. */
void Lend_Brought(int client)
{
	s_bBring[client] = false;
}
