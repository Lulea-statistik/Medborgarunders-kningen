# Kolada – slutlig kvalitetsgranskning
Datum: 2026-12-17.

## Källor och jämförbarhet
- SCB-arkiv: `survey-data-49813649050-1` (samma arkiv i båda byggloggarna).
- Före namnbytet: [publiceringskörning efter #108](https://github.com/Lulea-statistik/Medborgarunders-kningen/actions/runs/49821781285), Pages-artefakt 17012991307.
- Efter namnbytet: [byggkörning #110](https://github.com/Lulea-statistik/Medborgarunders-kningen/actions/runs/50003685162), artefakt 17092745666; [fullständig publiceringskontroll #110](https://github.com/Lulea-statistik/Medborgarunders-kningen/actions/runs/50003685323).
- Båda använder 2021–2026. `lulea-findings.json` ingick inte i den separata byggartefakten och genererades lokalt från den nya artefaktens oförändrade SCB-paket med exakt #110:s generator. Publiceringskontrollen körde också generatorn.

## Resultat
| Kontroll | Utfall |
|---|---:|
| Frågor i katalogen | 112 |
| Verifierade Kolada-namn | 111 |
| Kvarvarande SCB-namn (TAB5871:1170) | 1 |
| Jämförda datafiler | 2 555 |
| Byteidentiska datafiler (SHA-256) | 2 552 |
| Därav frågekuber | 672 |
| Därav regionala paket | 1 872 |
| Därav årsvisa sammanställningar | 6 |
| Katalog – endast namnfält/metadata | Godkänd |
| Frågereferenser i question-character | 268 |
| Frågereferenser i lulea-findings | 710 |
| Analysfiler – alla övriga fält exakt lika | Godkänd |
| Numeriska klassificeringar för riksmönster i #110:s publiceringskontroll | 6 269 760 godkända |

Katalogens ursprungliga SCB-frågekoder, filer, år, regioner, bakgrunder och övriga metadata är lika. Frågekuber, regionspaket, sammanställningar, befolkning och resultatspårning är byteidentiska. De två härledda analysfilerna jämfördes strukturellt: endast frågornas visningsnamn får skilja. Statistiken är fortsatt SCB:s; Kolada används för benämningar, inte som en alternativ värdekälla.

Alla sex PR-kontroller i #110 var godkända, inklusive den numeriska och webbläsarbaserade publiceringskontrollen. Den publika deploymenten var ännu inte bekräftad vid denna jämförelse.

## Fortlöpande kontroll
`scripts/audit_kolada_site_labels.py --raw-data data` kontrollerar källtext per år och frågekod, korrekt namn och källa, unika Kolada-ID:n, oförändrad SCB-resultatpolicy och alla frågebundna namn i båda härledda analysfilerna. Nya eller ändrade frågor behåller SCB-namnet tills en ny match granskats. Webbläsartesterna kontrollerar källnoten, frågevalen, översikts- och analysrader samt årsrapportens sju fokusnamn.

För en reproducerbar versionsjämförelse, använd den gamla Pages-ZIP-artefakten och det fullständiga nybyggda site-data från **samma** råarkiv:
```bash
python scripts/audit_kolada_site_labels.py --site-data site-data \
  --baseline-pages-zip old-pages.zip
```
En jämförelse mot ett annat råarkiv kan ge legitima värdeförändringar och är då inte ett rent namnbytestest. Den permanenta publiceringsspärren använder inte gamla artefakter eller låser framtida statistik.
