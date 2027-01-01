# Tools

Small utilities for everyday work, in a window over your terminals: a timestamp converter, a JWT reader and signer, and a UUID and password generator. Open it, paste, click the answer to copy it, press Esc.

![Tools](preview.png)

## What you see

A 460 x 600 window on the theme's `surface` color.

- **Header, 40px:** a tool icon, "Tools", and `Esc close` on the right. Drag the window by it.
- **Tabs:** Epoch, JWT and Generate, side by side, the picked one filled `selected`. The last one used comes back.
- **Epoch:** a card with the current timestamp ticking in 26px, then a Convert card: one input, buttons for Now, Today 00:00 and Tomorrow 00:00, and rows for seconds, milliseconds, local time, UTC, ISO 8601 and how long ago. Then a Time zone card: the time now in one chosen zone, ticking in 26px, its date, offset and difference from here, and a search to change it.
- **JWT, Decode:** a box for the token, then chips for its algorithm and expiry, the header and payload as colored JSON, and a signature check.
- **JWT, Encode:** the header and payload as editable JSON, buttons for the algorithm and expiry, the secret, and the signed token in three colors.
- **Generate:** a UUID v4, then a password with its strength in bits, its length (− and +, or 16, 24, 32, 64), the kinds of characters to use, and a switch to avoid look-alikes. Each has a button for a new one.

- **Colors:** from the theme. The picked tab is tinted: Epoch `ansi3`, JWT `ansi5`, Generate `ansi2`. Each card has a dot. The header, payload and signature of a token are `ansi1`, `ansi5` and `ansi6`, on their cards and in the signed token. UUIDs and passwords are plain.

## How it behaves

- It opens with the input focused, ready to paste. The shortcut again, or Esc, closes it.
- A number is read as seconds, milliseconds, microseconds or nanoseconds by its size. A date without a zone is local. A line says how the input was read.
- The zone search takes a city, country, area or zone name ("Tokyo", "Vietnam", "Pacific", "UTC") and lists up to six in place of the clock. Click one, or press Enter for the first. The choice is kept until another is picked or the card's × clears it.
- Clicking the zone's time copies it with its offset, as `2026-12-31T11:41:22-05:00`.
- Clicking any result row copies it, and a notification says so.
- Times in a JWT (`exp`, `nbf`, `iat`, `auth_time`, `updated_at`) are spelled out beside the number, and expiry counts live.
- A leading "Bearer " and line breaks in a pasted token are ignored. Encrypted tokens are recognized but can't be read.
- HS256, HS384 and HS512 can be signed and checked. Others can be read only.
- A password is 8 to 128 characters, 20 at first, and has at least one of every kind chosen. The last kind can't be turned off. Changing a choice makes a new one.
- Under 60 bits is weak, under 80 fair, and the rest strong.
- Copying a UUID or password shows a notification that names it, without the value.
- Tokens, secrets and passwords stay in memory. Closing the window forgets them.
- Agent status has no effect on it.

## Built from

- `mods/tools/lib.js`: the logic, with no Herdr imports so Node can test it. `epoch.js`, `jwt.js` and `generate.js`: one class for each tool. `zone.js`: the Time zone card. `ui.js`: shared cards, rows and buttons. `main.js`: the frame and tabs.
- `keys.json`: Cmd+Shift+J on macOS, or Ctrl+Shift+J on Linux and Windows, runs `mod.open:tools`. Only the one for the person's system is needed.
- `mod.json`: a `window` overlay and a command palette entry.
- It runs `sh` with `cat` to read the zone list in `/usr/share/zoneinfo`, and `date` for the chosen zone's offset, when it starts and once a minute while Epoch shows. It doesn't use the network. It reads the clipboard only when Paste is clicked. It saves only the chosen tab, the zone and the password choices.
- In a layout: a block with `"mod": "tools"` and the id `tools`, inside a stack named `panel-body` in a column named `panel`. It then has no Esc hint and only ticks while shown.

To add a tool, write a class with `render(theme)` and `focus()` and add it to `TOOLS` in `main.js`. A tool with nothing to type into returns `false` from `focus()`, so the window takes the keyboard and Esc still works.

## Watch out

- Windows don't close on Esc by themselves, so the mod binds it, in the contexts `ToolsWindow` and `ToolsWindow > Input`. Only the window sets that context. Herdr drops such keys whenever `keys.json` is saved, so `bound-keys.js` binds them again.
- A press that isn't stopped drags a window. Stop it below the header, or selecting text moves the window.
- Use `cx.write_to_clipboard` and `cx.read_from_clipboard`, not `pbcopy` and `pbpaste`, which only macOS has.
- Herdr's JavaScript has no `Intl`, and `toLocaleString` ignores its `timeZone` without an error. Ask the system instead.
- `date` answers UTC for a zone it doesn't know, so accept only zones from the list. Windows has neither, and the card says it couldn't read the zones.
- Draw a password one character at a time. Coding fonts join pairs such as `.=` into one sign, which then reads wrong.
- Use `randomBytes` for passwords, never `Math.random`, and drop bytes that would make some characters likelier than others.
- Herdr's `crypto` has hashes but no HMAC, so `lib.js` builds it. The tests compare it with Node's.

## Done when

- `node --test tests/*` passes, and `herdr-app check` passes on the mod folder.
- The shortcut opens it, typing goes into the input, and Esc closes it.
- `1700000000` shows 2023-11-14 22:13:20 UTC, and clicking the row copies it.
- Choosing New York shows the same time as `TZ=America/New_York date`, and it is still chosen after a restart.
- Generate gives a new UUID and password each time, and the password follows the choices after a restart.
- A token made in Encode opens in Decode with "Signature verified".
