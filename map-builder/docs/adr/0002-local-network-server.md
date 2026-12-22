# Players join through a small server on the DM's laptop, over local Wi-Fi

Players move their own Characters from their phones. Phones can't reach the BroadcastChannel the DM Window and Table Window share, so something has to carry messages across the network. We run a small server on the DM's laptop, and Player Devices on the same Wi-Fi connect to it. Joining is by a QR code link with no accounts or passwords: the Player picks an unclaimed Character and the phone remembers it.

This replaces "no server" in PLAN.md. It keeps ADR 0001: the DM Window still owns all state, and a Player's move is a request that the DM Window accepts or refuses.

## Considered options

- **Hosted server on the internet**: lets players join from anywhere, but everyone is at the same table, and hosting adds cost, upkeep and accounts.
- **Accounts or per-Character PINs**: stop one Player taking another's Character, but this is a table of friends and the DM can release a claim.
