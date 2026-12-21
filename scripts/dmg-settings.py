# dmgbuild settings for the install disk image: the app on the left, the
# Applications folder on the right, an arrow between them. Nothing else.
# Called by scripts/release.sh:  dmgbuild -s scripts/dmg-settings.py -D app=… -D background=… "TeleProm" out.dmg
import os.path

app = defines["app"]
name = os.path.basename(app)

format = "UDZO"
files = [app]
symlinks = {"Applications": "/Applications"}
background = defines["background"]

default_view = "icon-view"
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
window_rect = ((240, 180), (640, 400))

icon_size = 128
text_size = 13
arrange_by = None
include_icon_view_settings = True
include_list_view_settings = False
icon_locations = {name: (160, 190), "Applications": (480, 190)}
