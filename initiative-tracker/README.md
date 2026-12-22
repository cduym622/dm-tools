# Initiative Tracker · Turnkeep

A responsive D&D initiative tracker for the table. This tool is independent of the other tools in the repository. See [the glossary](GLOSSARY.md) for the campaign terminology.

## Run locally

From `initiative-tracker/`, run the following command and open [Turnkeep](http://127.0.0.1:4173/).

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

The HTML, CSS, JavaScript, illustrations, and fonts are local. No build step, account, or package installation is required.

## Run a combat

1. Select **Start tracking**. Enter a name, choose **Character** or **Enemy**, and press Enter or **Add to roster**. Use the pencil to change a name, role, or portrait.
2. Choose **Save preset**. You can save the regular characters first, then add enemies for one fight. To update a preset, load it, edit the names, and save under the same name. Confirm before replacing it.
3. Choose **Enter initiative** and supply the whole-number total for each combatant, including any modifiers. Higher totals act first. Ties follow roster order.
4. Choose **Start combat**. Use **Next turn** and **Previous** to move through rounds. **End combat** keeps the names and clears initiative for the next fight.
5. The sun or moon in the header switches themes. The default follows your device until you choose a theme. **Try demo** runs separately from your saved combat.

## Saved data

Presets and the current combat stay in this browser under `dm-tools.initiative-tracker.v2`. On first use, Turnkeep reads the previous tracker's v1 data if available, preserving the original entry. Use the same browser, hostname, and port as before. A different device or origin has separate storage. Clearing site data erases local saves.

## Screenshots

[Browse both themes](screenshots/index.html) or open the [light](screenshots/light/) and [dark](screenshots/dark/) PNGs directly. The examples use sample names.

Spectral and DM Sans are distributed under the SIL Open Font License. Both licenses are in `assets/`.
