# MTG Deck Diff Tool

Compare two Magic: The Gathering decklists and get a pull list of what to add and remove, with card images from Scryfall and click-to-check-off as you find each card.

## Use

Open `index.html` in a browser. No install or build step.

1. Paste your current deck on the left and the new deck on the right.
2. Click **Compare**.
3. Switch between **To add** and **To remove**.
4. Group by **Rarity → Color** (rares and mythics together) or **Color → Rarity**.
5. Click a card when you've found it, or **Not found?** if you looked and don't have it. Statuses are saved in your browser per pair of lists.
6. **Export shopping list** gives every card to add that you haven't found, as `1 Card Name` lines. Copy it or download a `.txt`, then paste it into [TCGplayer Mass Entry](https://www.tcgplayer.com/massentry) to fill a cart. Tick "Only cards marked Not found" to leave out cards you haven't checked yet.
7. **Copy list** copies the grouped list as plain text.

## Supported list formats

`4 Island`, `1x Sol Ring`, `Lightning Bolt x3`, `Counterspell` (quantity 1), Moxfield/Archidekt exports with set codes (`(CMM) 400`), foil markers (`*F*`), section headers (`Commander`, `Deck`, `Sideboard`) and `#tags`. Cards under `Sideboard` or `Maybeboard` are left out.

## Notes

- Card data and images come from the [Scryfall API](https://scryfall.com/docs/api), so an internet connection is needed.
- Rarity comes from Scryfall's default printing of each card. A reprint you own may have a different rarity.
