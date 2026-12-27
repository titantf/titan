// titan-tf2loadout: why the weapons of a loadout are off here (#2656): in modes
// with their own weapons, in matches, in Medieval mode and in melee-only Sudden
// Death. Told once per map for each class and reason, and only to a player whose
// loadout has a weapon in a slot that is off. !tf2loadout says it each time.

/** More than there are reasons (PvpOff). */
#define REFUSED_REASONS 8

/* The classes (one bit each) the player heard it for, by reason. */
static int s_iRefused[MAXPLAYERS + 1][REFUSED_REASONS];

void Refused_Forget(int client)
{
	for (int i = 0; i < REFUSED_REASONS; i++)
	{
		s_iRefused[client][i] = 0;
	}
}

/** The player just got what their loadout gives here. */
void Refused_Tell(int client, int classType, PvpOff off)
{
	int reason = view_as<int>(off);
	if ((s_iRefused[client][reason] & (1 << classType)) != 0 || !Refused_Has(client, classType, off))
	{
		return;
	}
	s_iRefused[client][reason] |= 1 << classType;
	char text[192];
	Tf2L_RefusedText(off, text, sizeof(text));
	Titan_PrintPlain(client, "%s", text);
}

/** Their loadout has a weapon for this class, chosen or random, that stays off. "Use my own TF2 weapon" (#1851) is no such slot. */
static bool Refused_Has(int client, int classType, PvpOff off)
{
	int ownSlots = TitanOwnWeapon_Slots(client);
	int count = Fetch_Count(client);
	for (int i = 0; i < count; i++)
	{
		Tf2Item item;
		Fetch_Get(client, i, item);
		if (item.classType == classType && Tf2L_IsRefused(item.slot, off)
			&& Tf2L_FillsSlot(Slots_WeaponSlot(classType, item.slot), ownSlots))
		{
			return true;
		}
	}
	count = Fetch_RandomCount(client);
	for (int i = 0; i < count; i++)
	{
		Tf2Random slot;
		Fetch_GetRandom(client, i, slot);
		if (slot.classType == classType && Tf2L_IsRefused(slot.slot, off)
			&& Tf2L_FillsSlot(Slots_WeaponSlot(classType, slot.slot), ownSlots))
		{
			return true;
		}
	}
	return false;
}
