# Valuation and recorded sales

Automatic valuations use the midpoint of the latest valid instant-buy and instant-sell prices. No spread, ordering, age or timestamp-gap restriction prevents a midpoint. Fractional midpoints round down to whole GP to preserve existing portfolio storage. If only one valid quote exists, use it; if neither exists, retain the last valid saved price. Manual overrides remain unchanged.

Quotes older than seven days are labelled stale. Saved prices and unavailable prices are indicated separately. Unknown automatic prices are stored as null, excluded from totals with an incomplete-total indicator, and never silently replaced with zero. Incomplete totals do not create history snapshots. The existing market cache retains last-known item prices without additional requests.

Recorded GE sales deduct 2% per item, rounded down before multiplying by quantity. Prices below 50 GP incur no tax. RS3 tax is uncapped and bonds are exempt. OSRS tax is capped at 5,000,000 GP per item, with the Wiki's exempt item list encoded by tradeable item ID, including all four energy-potion doses. The existing sale dialog offers tax-free direct player trades and shows gross proceeds, tax and net proceeds.

New sales store their tax and channel. Cash credits, realized profit and ROI use net proceeds; undo reverses the exact credited amount. Historical records without tax retain their original proceeds and are never recalculated. Existing backups remain readable and new backups retain the optional sale fields.

Rules verified on 5 December 2026 against the [RS3 GE tariff](https://runescape.wiki/w/Grand_Exchange#Trade_tariff), [RS3 tax implementation](https://runescape.wiki/w/Module:Exchange), [RS3 bonds](https://runescape.wiki/w/Bond), [OSRS convenience fee](https://oldschool.runescape.wiki/w/Grand_Exchange#Convenience_fee_and_item_sink), [OSRS exemptions](https://oldschool.runescape.wiki/w/Category:Items_exempt_from_Grand_Exchange_tax) and [energy potions](https://oldschool.runescape.wiki/w/Energy_potion). Tradeable IDs were checked against the Wiki mapping during development; no runtime request was added.
