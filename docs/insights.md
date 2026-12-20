# Insights: from pixels to artworks

Status: concepts only. Implementation details are deliberately open.

## Core idea

Colour is just paint. The meaningful unit is the thing people were building: a flag, a character, a logo, a faction.
We call that an **artwork**.

An artwork is a set of pixels that belongs to one crowd **for a window of time**. It has a lifespan.
Example: Greece exists for 13 hours, then Turkey overwrites it. Greece dies, and an edge "Turkey overwrote Greece" exists.

## Concepts

- **Artwork**: a region of pixels, with a start, an end, and the crowd that built it.
- **Window**: a slice of time in which artworks are considered stable. Windows are adaptive (busy moments get more of them), not fixed.
- **Crowd**: users who painted together in the same area. User ids are hashed but consistent, so overlap between users is observable.
- **Lifespan and succession**: an artwork in one window can continue in the next, die, or be replaced by a different artwork on the same pixels.
- **Conflict graph**: artworks as nodes, "overwrote" as edges. This replaces the colour-to-colour chord diagram, since colour carries no meaning.

## Ideas, roughly in order

1. Discover artworks from behaviour (which users painted where), per window.
2. Name them by showing a vision model a crop of the region ("French flag", "the Void").
3. Track them across windows: birth, growth, death, who replaced whom.
4. Conflict graph of named artworks, plus territory over time.
5. User archetypes: embed users by the artworks they touch, then cluster (loyal artists, roamers, raiders, likely bots).
6. Defence score: how long a pixel survives given its neighbours and how contested it is.

## Decisions so far

- An artwork lives for a window of time, not for all 5 days.
- Windows are adaptive (starting rule: cut every N events; tune later).
- The app tells both stories: playback with artworks labelled as they appear, grow and die, and click-through into one
  artwork's biography (who built it, when it died, who overwrote it).
- The conflict graph shows **takeovers**: an edge exists only when a different crowd replaces a significant share of an
  artwork. Small overwrites are tracked as quieter "pressure", not as edges.
- An artwork's **crowd** is the set of Reddit users who painted it in the window. A takeover means a mostly different set
  of users now owns those pixels. Ids are hashed, so we can compare crowds but cannot say who or where they are.
- **Sequencing:** build the proper UI on what exists, deploy it, then add artworks as a second release (an overlay layer).
  The UI leaves a slot for it. Artwork research cannot block the first deploy.

## Geography

No location data exists. Two workarounds: guess a rough timezone from each user's hour-of-day activity, and treat the
canvas itself as the map (national artworks as territories).

## Caveats

- Discovered regions will be imperfect, and some names will be wrong. Spot-check before trusting any graph.
- Archetype labels (idea 5) are partly interpretation.

## Where it fits

Offline analysis that produces a small JSON for the UI to read. The streaming pipeline and the deployment do not change.
