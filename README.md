# tizen-launcher

A clean home screen for Samsung Tizen TVs, as a [TizenBrew](https://github.com/reisxd/TizenBrew) app module:
clock, greeting, a drifting colour background, a Favourites row (TizenTube, Netflix, Prime Video, Disney+,
BBC iPlayer…) and every installed app below it.

## Install
1. Install TizenBrew (Developer Mode on, Host PC IP `127.0.0.1` afterwards).
2. In TizenBrew press the green button > Add Module > GitHub (or type the full name) and add
   `EnemyBot3/tizen-launcher@boot` (the `boot` tag holds a fixed starter page that always loads the
   newest commit of `main`, so updates reach the TV at once).
3. Open it once: it sets itself as TizenBrew's auto-launch module, so opening TizenBrew opens Home.
   Turn on Settings > General > Autorun Last App on the TV to start in it.

Keys: arrows and OK; Red reloads. The remote's Home button still opens Samsung's own bar (Tizen reserves it).
