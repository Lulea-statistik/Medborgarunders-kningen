# SCB-frågor och Koladas nyckeltalsnamn – kartläggning (#109)

## Syfte

På webbplatsen ska de officiella namnen i Kolada kunna användas som visningsnamn i stället för SCB:s ibland ofullständiga frågeetiketter. SCB är fortsatt källa till alla resultat, osäkerhetstal, bakgrundsgrupper, geografier och tidsserier. Denna etapp ändrar inte någon fråga, frågekod, tabell eller visningsnamn i produktion.

## Granskning

- Utgå från den senast arkiverade och SHA256-verifierade SCB-webbdatabasen i GitHub Releases. Ta med alla frågekoder och år i katalogen, inklusive eventuella nya frågor.
- Hämta Koladas officiella API v3-metadata via titelsökning på medborgarundersökning och kontrollera två tidigare identifierade kandidat-ID (N00667, N00670). Metadatafältet `title` är det oförkortade nyckeltalsnamnet. Spara hela metadataobjektet, inklusive definition och källa.
- Jämför SCB:s direkt publicerade andel höga betyg för samtliga respondenter (bakgrundskod 000) med Koladas totalvärde (T) för samma kommun och kalenderår. Välj högst 16 kommuner med publicerade värden, inklusive Luleå/Boden och tillgängliga jämförelsekommuner samt geografisk spridning. Samtliga arkiverade år ingår. Ingen imputering eller komplettering av saknade värden.
- Ett starkt **numeriskt** kandidatpar kräver minst 12 observationer, minst fyra kommuner och två år, alla avvikelser högst 0,5 procentenheter (plus numerisk tolerans för avrundning), genomsnittlig absolut avvikelse högst 0,3 och minst tre procentenheters variation i de överlappande SCB-värdena. Även antalet avvikelser inom 0,1 procentenhet redovisas.
- Rangordna alternativa kandidater med faktiska numeriska överensstämmelser och kompletterande ordjämförelser mot frågeetikett och ämne. Ingen matchning enbart utifrån närmaste text. Gamla och nya frågor om korruption får inte sammanblandas genom invertering.

## Beslutsregler

| Status | Användning |
|---|---|
| unique_numeric_candidate | Unik stark numerisk kandidat. Definition, fråga, skalriktning och år måste granskas före godkännande. |
| ambiguous_numeric | Flera starka kandidater; manuell granskning. |
| collision_review | Samma kandidat har kopplats till flera SCB-frågor; inget automatiskt val. |
| insufficient_numeric | Otillräcklig överensstämmelse eller täckning; alternativa kandidater sparas. |
| no_candidate | Ingen kandidat identifierad. |

Alla rader har `approved: false` och `review_required: true` tills en separat granskning har godkänt dem. Numerisk likhet är inte samma sak som definitionsmässig likhet. Frågor som bara finns ett år, har ändrad skalriktning, sekretessmarkeringar eller publiceringsskillnader kan behöva ytterligare underlag. Vissa Kolada-nyckeltal kanske inte innehåller medborgarundersökning i titeln, så sökningen är inte ett bevis för att alla möjliga nyckeltal har hittats.

## Resultat och nästa etapp

GitHub Actions-artefakten `kolada-question-mapping` innehåller:
- `question-mapping.csv`: en rad per SCB-frågekod, officiell Kolada-titel och ID för unik numerisk kandidat, täckning och avvikelse.
- `question-mapping.json`: fullständig kartläggning inklusive alternativa kandidater och textöverensstämmelse.
- `kolada-metadata.json`: officiell metadata med definitioner och hämtningstid.
- `matched-series.json`: underlaget för omräkning och kontroll av varje kandidat.
- `scb-archive.txt`: vilket verifierat arkiv som användes.

Loggen innehåller även sammanfattade kandidater för granskning. Nästa PR låser endast faktiskt godkända mappningar och behåller den ursprungliga SCB-etiketten i separat fält. All logik (temavikter, rapporturval, historik, korruptionsundantag, länkar och beräkningar) ska fortsätta använda stabila SCB-koder eller ursprungsetiketter, aldrig Koladas visningsnamn. Omatchade frågor fortsätter visa SCB-formuleringen.

Metadata: Källa Kolada, [API v3](https://api.kolada.se/v3/docs). Resultaten i den befintliga webbplatsen: SCB.
