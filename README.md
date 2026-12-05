# rs3-wealth-tracker
Personal wealth tracking dashboard for RuneScape 3 and Old School RuneScape. Choose a game at the top of the app. One backup contains the portfolios for both games.

Run the unit tests with `npm test` (Node.js 18 or newer). The suite uses Node’s built-in test runner and requires no dependencies.

## Wiki API policy review

Reviewed the [RS3](https://runescape.wiki/w/RuneScape:Real-time_Prices#Acceptable_use_policy) and [OSRS](https://oldschool.runescape.wiki/w/RuneScape:Real-time_Prices#Acceptable_use_policy) policies on 2026-12-04. Both ask automated tools to send a descriptive User-Agent; contact information is optional. They reserve the right to restrict usage that threatens API stability but specify no fixed polling interval, client-cache lifetime, attribution requirement, or retry algorithm. The bulk-endpoint guidance is already followed: one `/latest` request serves all tracked items. Five-minute polling, the 24-hour catalog cache, in-flight request deduplication, saved-price fallback, and the existing Wiki source link are unchanged. Failed HTTP requests end the attempt without immediate automatic retries.

The app sends `Api-User-Agent: rs3-wealth-tracker - RS3/OSRS portfolio valuation (+https://github.com/nwturner1/rs3-wealth-tracker)` on price and catalog requests. CORS preflight checks for both games' `/latest` and `/mapping` endpoints returned HTTP 204 with `Access-Control-Allow-Headers: api-user-agent`, allowing this browser header without a proxy. Browser fetch requests still use the browser's ordinary User-Agent; Chrome silently drops a custom User-Agent ([MDN](https://developer.mozilla.org/en-US/docs/Glossary/Forbidden_request_header)).

**Policy acceptance remains unresolved; full compliance is not confirmed.** CORS permission establishes technical support, not a policy exemption. Ask the Wiki developers in the policies' `#api-discussion` channel to confirm that this `Api-User-Agent` satisfies their identification request. The reviewed Prices API policies do not explicitly document that alternative; MediaWiki-specific conventions should not be assumed to apply to the separate Prices API. The policies also recommend contacting that channel for real-time pipelines. No backend or proxy has been added.
