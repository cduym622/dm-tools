# DM Window owns all state; Table Window is a pure renderer

The Map Builder runs entirely locally in one browser, with the DM as the only operator. All state (Map, Grid, Tokens, Fog of War, Viewport) lives in the DM Window. The Table Window holds none of it: it only draws whatever the DM Window sends.

We chose this one-way flow even though a single page could just share state directly, because the long-term goal is for players to move their own Tokens from their own devices. A single owner that sends out state is the shape network sync will need, so moving to multiplayer replaces how state is delivered rather than how it's structured.

## Considered options

- **Shared state between windows**: simpler today, but it would have to be rewritten as soon as a third client (a player's device) appears.
- **Hosted multiplayer now**: the end goal, but it adds a server, accounts and hosting before the core table experience has been proven.
