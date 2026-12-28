# fodder-prices

Price history of EA FC 27 Ultimate Team cards (PC) for the Fodder browser extension.

A GitHub Actions job reads the public price file from [fut.gg](https://www.fut.gg) about every 10 minutes and records only the changes in the [`data`](../../tree/data) branch. Data older than about 31 days is removed.

- `collect.mjs` – the collecting script (the data format is described at the top of the file)
- `.github/workflows/prices.yml` – the schedule

Price source: fut.gg. A private project, not affiliated with fut.gg or EA.
