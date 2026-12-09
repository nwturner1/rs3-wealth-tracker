# Wiki API integration notes

## Requests and caching

The selected game uses bulk `/latest` requests, not per-item calls. Automatic startup/timer checks reuse a market cache younger than five minutes. Missing or older caches fetch again, and explicit refresh always fetches. Concurrent refreshes are deduplicated. Market Activity displays latest valid buy/sell reports, including prices below 1,000 GP, without a transaction-history endpoint. See [valuation rules](valuation-and-tax.md) for pricing and stale indicators.

Search uses `/mapping` with a one-hour catalog cache and shared in-flight request. Requests time out after 15 seconds. Failed price requests retain saved values without immediate retries. Failed catalog requests can use an older cache.

## Identification and policy review

The [RS3](https://runescape.wiki/w/RuneScape:Real-time_Prices#Acceptable_use_policy) and [OSRS](https://oldschool.runescape.wiki/w/RuneScape:Real-time_Prices#Acceptable_use_policy) policies reviewed on December 4, 2026 request a descriptive User-Agent with optional contact details, reserve API-stability restrictions, and specify no fixed polling interval, cache lifetime, attribution requirement or retry algorithm.

The app sends this header on price and catalog requests:

```text
Api-User-Agent: rs3-wealth-tracker - RS3/OSRS portfolio valuation (+https://github.com/nwturner1/rs3-wealth-tracker)
```

Development preflights for both games' `/latest` and `/mapping` returned HTTP 204 with `Access-Control-Allow-Headers: api-user-agent`. Requests retain the browser's ordinary User-Agent. [Chrome drops custom User-Agent headers](https://developer.mozilla.org/en-US/docs/Glossary/Forbidden_request_header).

**Policy acceptance is awaiting the API team's response.** The user has contacted the team. CORS support does not establish policy compliance. The Prices API policies do not explicitly document the alternative header, and MediaWiki conventions may not apply. The policies recommend `#api-discussion` for identification questions and real-time pipelines. No backend or proxy is used.
