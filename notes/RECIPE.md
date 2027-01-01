# Notes

A folder of Markdown and text files, as a side panel or a floating window: a tree with search, and an editor in the same place. They stay plain files, so any other program can use them too.

![The list, and an open note](preview.png)

## What you see

- **List:** a 42px header with settings, new folder and new note. A search field. Folders first, A to Z, then notes, each with its name and when it last changed. A 30px footer with the number of notes, the folder, and the order: Recent or A–Z.
- **Colors:** from the theme. Each top-level folder has one of `ansi1` to `ansi6`, picked by its name and different for up to six folders, and the notes and folders inside share it. Notes in no folder are gray. Saved is `ansi2`, Unsaved `ansi3`, and a conflict `blocked`.
- **On hover:** buttons to preview, rename or delete a note, and to add a note or folder inside a folder.
- **Open note:** takes the list's place. The header has a back arrow, the name, Saved or Unsaved, then find, preview, rename and delete, and Save when there is something to save.
- **Window:** the same, 480 x 620, with `Esc close` in the list's header. Drag it by the header.
- **First time:** "Where should notes live?", with Choose folder and Use ~/Notes.
- **Settings:** the folder, and whether notes open in Herdr's editor or another app. For Herdr's editor, whether to save while typing.

## How it behaves

- Every `.md`, `.markdown` and `.txt` file in the folder is a note, subfolders included. Hidden files are left out. Changes made elsewhere show up by themselves.
- Search matches names as you type, and text inside notes from two letters on. Enter opens the first result.
- A new note's name may hold folders: `a/b` makes `b` in `a`. Without a name it gets the date and time. Renaming the same way moves it, and so does dragging it onto a folder.
- Leaving a note with unsaved changes asks: Save, Discard or Cancel. With saving while typing on, it saves 0.7s after the last key.
- It never overwrites a note that changed since it was opened. It offers "Load theirs" or "Keep mine".
- Deleting asks first, then moves to the Trash.
- The window opens with the search field focused, and a note opened in it is ready to type in. Esc undoes one thing at a time: find, a rename, a note, the search, then the window. The shortcut closes it at once and saves the open note.
- The panel and the window can both be open. Shortcuts act in the one last used, and each follows what the other saves.

| | macOS | Linux |
|---|---|---|
| Open or close the window | Cmd+Shift+Y | Ctrl+Shift+Y |
| New note, new folder | Cmd+N, Cmd+Shift+N | Ctrl+N, Ctrl+Shift+N |
| Save | Cmd+S | Ctrl+S |
| Find, replace | Cmd+F, Cmd+Alt+F | Ctrl+F, Ctrl+H |
| Preview, settings | Cmd+E, Cmd+, | Ctrl+E, Ctrl+, |
| Rename or move | F2 | F2 |

All but the first work while Notes has the keyboard. Save, find and replace are built in; the others come from `keys.json`.

## Built from

- `mods/notes/main.js`: the panel and its settings dialog. `lib.js`: paths, settings and shell scripts, without Herdr imports so Node can test them.
- `mod.json`: a `window` overlay and a command palette entry.
- In a layout: a block with `"mod": "notes"`. With `"props": {"bare": true}` it draws no frame of its own.
- Shared state: `notes.folder` and `notes.editor`, the same for every layout. Open folders, the last note and the order are in `localStorage`.
- It runs `find`, `stat`, `grep`, `mkdir`, `mv`, and `gio` on Linux, and the app command from the settings. It doesn't use the network. Errors go to `~/.cache/herdr-notes/notes.log`.

## Watch out

- Herdr gives a mod's key commands to every copy that shows, so the copies agree on the one in use. Esc is bound in the window's own key context, `NotesWindow`.
- Herdr drops the keys a mod bound whenever `keys.json` is saved. `bound-keys.js` binds them each time the mod starts and again when that file changes.
- A press that isn't stopped drags a window. Only the header lets it through, or dragging a note would move the window.
- Pass paths to shell scripts as arguments, never inside the script's text: notes have quotes and `$` in their names.
- `stat` differs between macOS and Linux. Windows has none of these commands, so it isn't supported.
- Without `gio`, put deleted notes into the freedesktop.org trash by hand, with its record. Never fall back to `rm`.
- Write with the text last read from disk as the expected content. That is what catches a change made elsewhere.
- Herdr's editor can't select or scroll from a script. While find is open, the note is in a plain text box, which can.
- Herdr's JavaScript ignores date format options, so the dates are made by hand.

## Done when

- `node --test tests/*` passes, and `herdr-app check` passes on the mod folder.
- A new note opens in the editor and appears in the folder; a file added there by another program appears in the list.
- Changing an open note in another program, then saving here, asks instead of overwriting.
- Opening a note leaves the installed layout file as it was.
