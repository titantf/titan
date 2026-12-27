// titan-tf2loadout: the loadout came after the spawn, because the site was slow
// or away (#2653). The player gets it then, as after a resupply: only in slots
// that still have what TF2 gave them (weapons.sp), so a weapon they picked up, one
// kept from MvM and a Legend's stay. A change that would break off what they do
// waits for the next resupply, and the chat says so.

/* They got their items in this life while their loadout was not here yet. */
static bool s_bLate[MAXPLAYERS + 1];

void Late_Set(int client, bool late)
{
	s_bLate[client] = late;
}

/** The first answer for this player is here. */
void Late_Give(int client)
{
	if (!s_bLate[client])
	{
		return; // Timer_Give still comes, or they are not in the game yet
	}
	s_bLate[client] = false;
	Tf2Loadout loadout;
	PvpOff off = Tf2L_Off();
	TFClassType cls = TF2_GetPlayerClass(client);
	if (!Tf2L_Ready() || !Give_Fits(client, off) || !Fetch_Loadout(client, view_as<int>(cls), loadout))
	{
		return;
	}
	if (Random_Runs() || Random_IsBusy(client) || (cls == TFClass_Engineer && Worn_HasBuildings(client)))
	{
		Titan_PrintPlain(client, "\x05Your TF2 loadout is here:\x01 you get it at your next spawn or resupply.");
		return;
	}
	Give_Loadout(client, loadout, off);
}
