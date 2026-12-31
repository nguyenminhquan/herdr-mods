# herdr-mods

My mods and themes for the Herdr desktop app.

## Themes

- `grovebox`: neutral dark gray, with matching panel colors

## Install

Install Herdr and open it once, then:

```bash
git clone git@github.com:nguyenminhquan/herdr-mods.git
cd herdr-mods
./install.sh
```

Pick `grovebox` in Herdr's theme menu.

## Add or update

Folders here mirror `~/.config/herdr-app` (`themes/<name>.json`, `mods/<name>/`).
Edit files here, not in Herdr's folder, then run `./install.sh`. On other
machines, run `git pull && ./install.sh`.

The script copies files because Herdr does not live-reload symlinks. It saves
any file it replaces in `~/.cache/herdr-mods-backup`, and it never deletes: if
you remove something here, remove it from `~/.config/herdr-app` too.
