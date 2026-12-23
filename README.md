# Map Builder

Map Builder is the DM workspace. Run it on the laptop to manage battle maps, Tokens and Fog of War. The Table Window shows the map on a monitor lying flat on the table, and players can move their Characters from their phones.

- What it does and why: [PLAN.md](./PLAN.md)
- Vocabulary: [GLOSSARY.md](./GLOSSARY.md)
- Architecture decisions: [docs/adr/](./docs/adr/)

## Start a session

Install Node.js with npm (Node 24 works). On a Mac, double-click [Start DM Tools.command](./Start%20DM%20Tools.command) to open Map Builder. The first run installs dependencies, so run it once with internet access before game night. Leave the server's Terminal window open for the session. Double-click the shortcut again to reopen the app. Press Ctrl+C in the server window to stop it.

From a terminal, run these commands at the repository root.

```sh
npm ci             # first checkout or after dependencies change
npm start          # build and serve Map Builder
```

Open [Map Builder](http://localhost:5173/) in Firefox. Use the same browser profile, hostname and port each time to see your saved maps. Both development and game sessions accept connections from the local network, so use trusted Wi-Fi.

## Development

Run `npm run dev` for live updates, `npm test` for the test suite, and `npm run build` to type-check and build all three views into `dist/`.

Add new DM tools to the existing DM Window so the current map and table session can stay open. The [DM Window owns session state](./docs/adr/0001-dm-window-owns-state.md).

- `src/dm/` contains the DM interface, actions, state and browser storage.
- `src/table/` and `src/player/` contain the table display and phone controls.
- `src/shared/` holds shared types, map logic, rendering and message formats.
- `server/` connects player devices to the DM through the local relay.

## At the table

1. Open the DM Window and click **Open Table Window**. Allow pop-ups if Firefox asks.
2. Drag the Table Window onto the table monitor and click **Go full screen**.
3. Choose the table screen. The first time, click **Calibrate this screen**, hold a ruler against the amber bar on the monitor and adjust it until it measures exactly 5 inches.
4. Open or create a map.

In the editor, the amber **Table bar** at the bottom controls what the players see: True Scale, the Square size on the table, Follow me, and Show here. If the Table Window's browser zoom isn't 100%, a warning appears above it. Click the Table Window and press ⌘0 (Ctrl+0).

## Maps

- **Drawn grid:** a 1-inch grid of any size. You can add a picture underneath, then use **Adjust background** to drag it into place and resize it.
- **Printed grid:** a book map with its own grid. Click one grid corner, then another far away, and enter how many Squares lie between them. Fine-tune with the arrow keys.

Maps save automatically in the browser. Use **Export map file** (`.dmmap`) on the map list to back one up or move it to another computer.

## Tokens

Make tokens at [TokenStamp](https://rolladvantage.com/tokenstamp/), save them as PNG, then import them or drop the files onto the map. Each token has a creature size that sets how many Squares it covers, and an optional number badge.

## Players on phones

Players can join from their phones over the same Wi-Fi as the laptop and move their own Character. Nothing else on the map responds to them.

1. Start Map Builder with `npm run dev`, or `npm start` on game night (it builds once, then serves the finished app). Both listen on the network and run the small player server (see [ADR 0002](./docs/adr/0002-local-network-server.md)).
2. Build the Party: in the editor, pick a Token in the Token Library and choose **Add to Party**. Under **Party** in the left panel you can rename each Character, set its Creature Size and pick its outline colour. The Party is kept across Maps.
3. Place each Character: drag it from **Party** onto the map, or select it and click **Place in view**. A Map holds one Token per Character; placing it again moves that Token.
4. Click **Players** in the Table bar (or on the map list) and let the Players scan the QR code. If a phone can't open the link, try the other addresses listed there. Each Player picks a Character nobody has claimed, and the phone remembers it.
5. **Players can move** in the Table bar stops every Player moving when it's off. Moves onto fogged Squares are always refused.
6. The Players dialog and the Party show each Character as **Unclaimed**, **Connected** or **Gone** (claimed, but the phone is away). **Release** frees a Character and sends that phone back to the Character list.

## Controls

| Action | Input |
| --- | --- |
| Pan | Scroll / two-finger swipe, drag empty space, right-drag, or hold Space and drag |
| Zoom | Pinch, or ⌘/Ctrl + scroll, or the zoom control bottom left |
| Fit map to window | `0` |
| Select and move | `V` |
| Reveal brush / fog brush | `E` / `B` |
| Reveal area / fog area | `R` / `F` |
| Brush size | `[` `]` |
| Move selected token | Arrow keys |
| Remove selected token | Delete |
| Undo / redo | ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y) |
| Move what players see | Drag the amber **Table view** tab, or **Show here** in the Table bar |
| All shortcuts | `?` |
