# FireTrace GTM events

The web client queues one Google tag event per action through the existing
GTM-5HGLWWD5 container on https://chayrung.vn. Do not add a second GA4 event
tag for these same events. The client does not set a separate destination.

| Event | When it fires | Custom parameters |
| --- | --- | --- |
| `map_view` | Main map mounted, once per page load. Renderer swaps and the province mini-map are excluded. | None |
| `hotspot_click` | A person picks an individual hotspot. Excludes hover, case pins and opening a group without selecting a point. | `click_source` = map, group, list or nearby |
| `province_view` | A person selects a province on the map or loads valid provincial details. | `province_code`, `view_source` = panel or page |
| `alert_subscribe` | The server confirms a new region subscription or reactivation. Edits, cancellation, push permissions and failed saves are excluded. | None |

Use the page source alone for a full province page report. A panel followed by
a page is two detail views. For conversion rates, compare distinct users with
each event rather than raw event totals. One browser can follow several regions.

The follow form loads GTM only after activation. The tag can then perform its
normal automatic measurement for the rest of that page. No form field, push
token, identifier or coordinates are included in these custom parameters.
Demo mode, Do Not Track and Global Privacy Control suppress these custom events.
The existing public page loader and first-party usage counters are separate.
