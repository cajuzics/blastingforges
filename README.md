# Blasting Forges

An unofficial Foundry VTT (v14) game system for playing hoverboard-and-raygun teen adventures with the rules from *Slugblaster* by Mikey Hamm.

This repository contains only original code and summarized rules. It does not include the rulebook text. You need your own copy of the book to play.

## Development

- No build step: the system is plain ES modules, Handlebars templates and CSS.
- Rule logic that does not depend on Foundry lives in `module/rules/` and is covered by tests in `tests/`.
- Run the tests with `npm test` (Node 22+).

## Installing

In Foundry, go to **Game Systems → Install System** and paste this manifest URL:

```
https://github.com/cajuzics/blastingforges/releases/latest/download/system.json
```

## Releasing

Publish a GitHub release tagged `vX.Y.Z`. The Release workflow sets that version in `system.json`, builds `blastingforges.zip` and attaches both to the release.

## Installing for local testing

Clone this repository into your Foundry data folder as `Data/systems/blastingforges`, then restart Foundry.
