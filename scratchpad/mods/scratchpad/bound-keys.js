// Keys a mod binds for its own fields. Herdr drops them whenever keys.json is saved: it
// rebuilds its keys from that file alone. So they are bound each time the mod starts, and
// again when the file changes. Binding a key twice does nothing more than once.
// No Herdr imports, so plain Node can test it.

const LOOK = 1000;
// Herdr reads the file within a second. What was bound before that is dropped.
const AFTER = 2000;

// Runs for as long as the mod's copy lives. `read` gives the text of keys.json.
export async function keepBound({ bind, read, sleep }) {
  bind();
  let seen = await read();
  for (;;) {
    await sleep(LOOK);
    const text = await read();
    if (text === seen) continue;
    seen = text;
    bind();
    await sleep(AFTER);
    bind();
  }
}
