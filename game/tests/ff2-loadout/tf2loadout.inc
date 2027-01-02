
// Added to titan-tf2loadout/fetch.sp on the test server only (game/tests/ff2-climb.sh): an answer of the site with these
// weapons, -1 for none in that slot.
public void Test_Loadout(int client, int primary, int secondary, int melee)
{
	static const char names[][] = { "primary", "secondary", "melee" };
	int weapons[3];
	weapons[0] = primary;
	weapons[1] = secondary;
	weapons[2] = melee;
	char items[1000], text[1200];
	for (int i = 0; i < 3; i++)
	{
		if (weapons[i] >= 0)
		{
			Format(items, sizeof(items), "%s%s{\"slot\":\"%s\",\"defindex\":%d,\"skin\":0,\"wear\":0,\"unusual\":0,\"australium\":false,\"festive\":false,\"killstreak\":0,\"sheen\":0,\"killstreaker\":0,\"paint\":0,\"paint2\":0,\"style\":-1,\"spells\":[]}",
				items, items[0] == '\0' ? "" : ",", names[i], weapons[i]);
		}
	}
	FormatEx(text, sizeof(text), "{\"enabled\":true,\"loadouts\":[{\"classType\":%d,\"slug\":\"test\",\"name\":\"Test\",\"items\":[%s]}]}",
		view_as<int>(TF2_GetPlayerClass(client)), items);
	JSONObject body = JSONObject.FromString(text);
	Fetch_Take(client, 200, body, "");
	delete body;
}

/** The player may have weapons of ours now. */
public bool Test_Fits(int client)
{
	return Give_Fits(client, Tf2L_Off());
}
