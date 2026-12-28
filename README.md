# fodder-ceny

Historia cen kart EA FC 27 Ultimate Team (PC) dla dodatku Fodder.

Zadanie GitHub Actions co ok. 10 minut odczytuje otwarty plik cen z [fut.gg](https://www.fut.gg) i zapisuje same zmiany w gałęzi [`data`](../../tree/data). Dane sprzed ponad 31 dni są usuwane.

- `collect.mjs` – skrypt zbierający ceny (opis formatu na początku pliku)
- `.github/workflows/ceny.yml` – harmonogram

Źródło cen: fut.gg. Projekt prywatny, niepowiązany z fut.gg ani EA.
