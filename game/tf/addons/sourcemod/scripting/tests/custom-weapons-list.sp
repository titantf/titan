// The nine custom weapons (titantf/titan#886) as they must be: class, item, slot, clip and stats. Part of
// test-titan-custom-weapons.sp.

enum struct Weapon
{
	char file[32];
	TFClassType cls;
	char inherits[40];
	char classname[40];
	int defindex;
	int slot;             // where the player has it (GetPlayerWeaponSlot)
	int clip;             // shots in it, 0 for a weapon without a clip
	char attributes[192]; // name=value, with ; between them. A + for = : TF2 adds it, else it multiplies
}
Weapon s_Weapons[] =
{
	{ "scout/pit-stop", TFClass_Scout, "TF_WEAPON_SCATTERGUN", "tf_weapon_scattergun", 13, 0, 4,
		"Reload time decreased=0.75;speed_boost_on_kill+3;clip size penalty=0.67" },
	{ "soldier/siege-bell", TFClass_Soldier, "TF_WEAPON_ROCKETLAUNCHER", "tf_weapon_rocketlauncher", 18, 0, 3,
		"damage bonus=1.2;Blast radius increased=1.15;fire rate penalty=1.35;clip size penalty=0.75" },
	{ "pyro/leaf-blower", TFClass_Pyro, "TF_WEAPON_FLAMETHROWER", "tf_weapon_flamethrower", 21, 0, 0,
		"airblast pushback scale=1.25;airblast cost decreased=0.75;damage penalty=0.8;weapon burn dmg reduced=0.75" },
	{ "demoman/short-fuse", TFClass_DemoMan, "TF_WEAPON_GRENADELAUNCHER", "tf_weapon_grenadelauncher", 19, 0, 3,
		"fuse bonus=0.6;Projectile speed increased=1.15;clip size penalty=0.75" },
	{ "heavy/night-shift", TFClass_Heavy, "TF_WEAPON_MINIGUN", "tf_weapon_minigun", 15, 0, 0,
		"minigun spinup time decreased=0.7;aiming movespeed increased=1.25;damage penalty=0.85;maxammo primary reduced=0.75" },
	{ "engineer/site-foreman", TFClass_Engineer, "TF_WEAPON_WRENCH", "tf_weapon_wrench", 7, 2, 0,
		"Construction rate increased=1.3;maxammo metal increased=1.25;Repair rate decreased=0.75;damage penalty=0.75" },
	{ "medic/house-call", TFClass_Medic, "TF_WEAPON_MEDIGUN", "tf_weapon_medigun", 29, 1, 0,
		"ubercharge rate bonus=1.2;overheal penalty=0.5" },
	{ "sniper/park-ranger", TFClass_Sniper, "TF_WEAPON_SNIPERRIFLE", "tf_weapon_sniperrifle", 14, 0, 0,
		"SRifle Charge rate increased=1.5;aiming movespeed increased=1.5;sniper no headshots+1" },
	{ "spy/paper-trail", TFClass_Spy, "TF_WEAPON_REVOLVER", "tf_weapon_revolver", 24, 0, 6,
		"add cloak on hit+10;Reload time decreased=0.75;damage penalty=0.85" }
};
