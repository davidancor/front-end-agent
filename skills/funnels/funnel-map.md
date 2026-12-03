# How to draw a funnel

A user experience funnel is one customer journey toward one goal. A repo has several.

## Find the funnels

Look in this order, and stop adding when a source repeats one you have:

1. The brand pack's `cta` and its `measure.events`. They name where the brand wants visitors to go.
2. The site's routes and its main navigation.
3. The verify skill's feature map, `features/README.md`.
4. The doors: the top landing pages in the visitor data. [sources/ga4.md](sources/ga4.md) ranks them.

One funnel per goal, never one funnel per page. Name it by what the customer gets: `get-matched`, `calculator`, `new-project`.

The list is wider than the main conversion. It includes the search entry, the offer, and the lead capture, each as its own funnel or its own stage.

Mark one funnel `main`: the one that ends in the brand's primary conversion event. When one funnel's last stage starts another funnel, link them with `feeds`, and name the funnel and the stage on the other side.

## Draw the stages

Three to seven stages. A stage is one thing the customer does, on one page or screen, that ends in one countable event.

For each stage write:

| Field | Rule |
|---|---|
| `id` | A verb from the customer's side: `arrive`, `enter-weight`, `lead-click`, `submit` |
| `paths` | Every exact page where the stage happens. List each one, such as all five calculator pages. A lone `*` means any page, for a site-wide button. A partial pattern such as `/tools/*` is refused, because it counts pages that are not this journey |
| `event` | The event that counts it, from the brand pack's event list. With no event, the page view of `paths` |
| `experiences` | The walks that prove this stage. At least one. A stage that would send real data on the live site, such as a form submit, is walked on a local copy only. On the live site its list is empty, and the map says so |

A stage that only the code can see is not a stage. "Validate the form" is not a stage. "Read the error and fix the field" is.

## What the customer does, thinks, and feels

A stage may carry seven optional fields: `goal`, `action`, `place`, `thought`, `mood`, `pain`, `chance`. `scripts/schemas/funnel.schema.json` defines them.

- `goal`, `action`, and `place` come from the walk and the data: the clicks, the keys, the scroll, the taps on the heatmap.
- `thought`, `mood`, and `pain` come only from real evidence: a recording, a review, a support message, the brand's value map. Name the source in the same string.
- `chance` is the change that would help. It answers a `pain` or a number.
- With no evidence, `thought`, `mood`, and `pain` say "no evidence". An invented emotion is worse than an empty cell.

## Check the map before you show it

- Every optional field that is present names its evidence.
- Every stage has its `paths`. Every stage that is safe to walk has at least one experience.
- The stages are in the order a customer meets them.
- The main funnel ends in the brand's conversion event.
- No two funnels share the same goal.
