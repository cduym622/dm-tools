# Map Builder: MVP Plan

Agreed in a design grilling session on 2026-12-20. Terms are defined in [GLOSSARY.md](./GLOSSARY.md); architecture decisions are in [docs/adr/](./docs/adr/).

## Setting

- The laptop runs the DM Window. An external monitor lies **flat on the table** and shows the Table Window.
- Play uses **digital Tokens only** (no physical minis), so the 1" scale is optional (True Scale).
- The DM runs the app. Players can join from their phones and move their own Character, and nothing else (see "Players" below and ADR 0002).

## Platform

- A browser app that runs locally: TypeScript + Vite, React for the DM Window's menus and panels, PixiJS for drawing the map, tokens and fog.
- **Firefox is the primary browser.** Don't use Chromium-only APIs such as Window Management.
- A small server on the laptop lets phones on the same Wi-Fi join (ADR 0002). It only passes messages; the DM Window still owns all state (ADR 0001). No accounts.
- `npm run dev` starts the app and the server together, listening on the network. `npm start` serves the finished build for game night.

## Windows

- **DM Window**: all controls, and it holds all state (ADR 0001). It has its own pan and zoom, independent of the Table Window. The Viewport appears as a rectangle you can drag; a "follow" switch makes the two views move together.
- **Table Window**: shows only the Map, Tokens and Fog of War. It has no controls. The one exception is the ruler shown during calibration.
- Opening it: an "Open Table Window" button opens a pop-up. The DM drags it onto the monitor and clicks a "Go full screen" prompt.
- If the Table Window's browser zoom isn't 100% (detected through a change in pixel density), the DM Window shows a warning.

## Calibration

- At startup the DM must **choose or create a Calibration Profile**. The app suggests the profile whose saved resolution and pixel density match the Table Window's screen, and the DM confirms it.
- Creating a profile: a ruler bar is drawn in the Table Window. The DM holds a real ruler against it and drags a slider in the DM Window until the bar is exactly 5". The result is saved.
- A "recalibrate" button is always available.

## Maps

A Map is one thing that can be set up in two ways:

- **Drawn Grid**: the app draws the Grid at a fixed size. An optional Source Image goes underneath and can be moved and resized freely. With no image it's a blank battle grid.
- **Printed Grid**: the DM clicks two grid corners N Squares apart on the Source Image, then fine-tunes with the arrow keys.

Other settings:

- **Grid lines switch** on the Table Window: on by default for Drawn Grid Maps, off by default for Printed Grid Maps.
- **True Scale switch**: when on, Table Window zoom is locked to one Square = one real inch (based on the active Calibration Profile). When off, zoom is free. Panning works either way.

## Tokens

- PNG files from TokenStamp are imported into a reusable **Token Library**.
- Each Token placed on a Map is its own copy, with an optional **number badge** set by the DM. The badge shows on the Table Window too.
- **Creature Size** sets how many Squares a Token covers: Tiny/Small/Medium 1×1, Large 2×2, Huge 3×3, Gargantuan 4×4. A Token's edges snap to Square edges, and it scales with zoom.

## Fog of War

- A new Map starts fully fogged.
- Tools: a freeform **eraser** (reveal) and **fog brush** (hide again), both with adjustable size and soft edges, plus a **rectangle** tool that reveals or hides an area.
- Fog shows as a see-through grey in the DM Window and **solid black** in the Table Window.
- A Token is shown on the Table Window only if its **centre is revealed**.

## Saving

- **Automatic saving** to IndexedDB after every change. Reopening a Map restores it exactly as it was: Grid, Tokens, fog and Viewport.
- **Undo and redo** for fog edits and Token moves.
- Saved Maps appear as a **flat list** with names and thumbnails.
- **Export and import**: each Map is a single zip file with a custom extension, containing the Source Image, Grid, Tokens with their images, and fog.

## Players

Added in a second grilling session on 2026-12-21.

- **Party**: the DM keeps a list of Characters (name, image from the Token Library, Creature Size, outline colour). Colours come from a set of 8, first unused first; the DM can change them. The Party is kept across Maps.
- **Placing**: placing a Character on a Map links its Token automatically. A Map holds at most one Token per Character; placing it again moves the existing one.
- **Joining**: the DM Window shows a QR code and a written join link using the laptop's Wi-Fi address. A Player opens it, picks a Character nobody has claimed, and the phone remembers it. No accounts, names or PINs. Anyone on the Wi-Fi can join (a known gap; a "Let Players join" switch can come later).
- **Claims**: the first claim wins; the loser sees "<Name> was just taken" and picks again. A reload or dropped connection reconnects to the same Character. A Character stays claimed while its phone is away (shown as Gone) until the DM clicks **Release**, which sends that phone back to the Character list.
- **Players list** in the DM Window: each Character, which phone has it, Connected or Gone, a Release button, the QR code and the link.
- **The phone** shows only the **Table View**: the part of the Map the Table Window is showing, with the same fog and hidden Tokens left out (changed on 2026-12-21; phones used to see the whole Map). Everything outside it is black, and Tokens outside it aren't sent. The phone opens fitted to the Table View; the Player can pinch-zoom and pan but never past its edges, and the phone follows when the DM moves the Table View. The Player's own Character shows even under fog. If the DM moves the Table View so the Character is outside it, the phone says "<Name> is off the table right now" and the Character can't move. One finger drags the Character, one finger on empty map pans, and a "Find <Name>" button re-centres. The Character has an outline in its colour. Other Tokens can't be touched. Messages for "isn't on this map yet" and "Waiting for the DM". Map images are scaled to at most 4096 px for phones.
- **Moves** are requests. The DM Window refuses a move if **Players Can Move** is off, the phone doesn't own the Character, or **any** Square the Character would cover is outside the Table View or fogged. A refused move slides back. Accepted moves show at once on every screen and go into the DM's undo history. If the DM is dragging the same Token, the DM wins.
- **Players Can Move** is a switch in the DM Window's Table bar, on by default. No turn order.
- **Phones**: recent iPhone Safari and Android Chrome, over plain HTTP, so no features that need a secure page (vibration, installing as an app).

## Out of scope

Hosted multiplayer over the internet, accounts, turn order and initiative, automatic grid detection, a TokenStamp clone, Token conditions and rotation, campaigns or folders, textured fog, and Chromium-only features.
