# Riksmönster – gemensam metod M2

## Källa och avgränsning

Endast direkt publicerade andelar höga betyg och tillhörande osäkerhetstal med SCB-proveniens i det byggda datapaketet. Jämför regionens värden med den publicerade regionkoden 00 (riket), aldrig ett oviktat kommunmedel. Riket inkluderar den valda regionens svar och deltagande kommuner kan variera över tid. Riksmönster är en beskrivande jämförelse, inte oberoende replikation, formell lokal signifikans eller kausal effekt.

| Sida | Huvudkontrast B − A | Övriga kontraster |
|---|---|---|
| Kön | Kvinnor (020) − män (010) | Inga |
| Inkomst | Hög (190) − låg (170) | Alla par mellan 170, 180, 190 |
| Ålder | 65+ (060) − 18–29 (030) | Alla par mellan 030, 040, 050, 060 |
| Tätort | Utanför tätort (120) − centralort (100) | Alla par mellan 100, 110, 120; ingen ordinal trend |
| Tid | Senaste − valt referensår, samtliga (000) | Ingen ytterligare kontrast |

Tid: förvalet använder frågans publicerade observationer; alternativet gemensamma observationsår använder regionens första/senaste observationsår även om frågan saknar värde. Föregående deltagandeår är föregående observation enligt vald periodregel, kalenderår måste vara exakt året före senaste. Riket använder exakt de regionalt valda ändpunkterna; inga alternativa nationella år får väljas. Korruptionsfrågor undantas från tidsjämförelser på grund av metodbrott. Valet av slutår är en övre gräns, inte nödvändigtvis senaste faktiskt publicerade observation.

## Klassificering

För varje par beräknas d = B − A och u = uA + uB (procentenheter). Det konservativa spannet d ± u är **inte ett 95-procentigt KI för differensen**. Inget oberoendeantagande görs. Kräv direkt publicerade värden och icke-negativa ändliga marginaler för samtliga kontraster i båda regioner. Tecken betraktas som noll inom 1e-9 pe (numerisk tolerans).

| Klass | Regel i prioritetsordning |
|---|---|
| Grå – underlag saknas | Minst en kontrast saknar direkt värde eller marginal |
| Grå – otydlig riktning | Rikets huvudspann innehåller noll eller lokal huvudkontrast är noll |
| Röd × | Tydlig nationell huvudriktning och motsatt lokal punktriktning |
| Gul ! | Samma huvudriktning men minst en annan nationellt tydlig parvis kontrast har avvikande lokal punktriktning, eller huvudkontrasternas absoluta differens överstiger vald tolerans |
| Grön ✓ | Samma huvudriktning, ingen avvikande nationellt tydlig parvis kontrast och huvudkontrasternas differens inom tolerans |

Nationellt tydlig betyder abs(d) > u (med numerisk tolerans). Lokal tydlighet bedöms separat med samma regel; en stor lokal marginal ger inte automatiskt grön klass. Om en sekundär nationell kontrast är otydlig ställs inget riktningskrav på den. Toleransen är 5 pe som förval, 2 eller 10 pe som känslighetsval. Endast den primära kontrastens storlek bedöms mot toleransen, inte spridningen max–min eller samtliga kontraststorlekar. Grön innebär därför inte att varje delgrupp har samma nivå. Ikonens korta hovringstext förklarar resultatet på enkel svenska i högst två meningar, med en varning om den lokala huvudriktningen är osäker. På tidssidan visas dessutom de faktiska åren när båda är kända och skilda. Numeriska detaljer finns i tabellerna, metodbeskrivningen och granskningsdata. Riksmönster och kontroller döljs när riket är valt.

## Slutlig numerisk kvalitetssäkring

- `scripts/national-pattern-final-audit.cjs --numeric`: jämför produktionsfunktionerna med oberoende beräkningsregler för alla tillgängliga kommuner och län, samtliga slutår och frågor, alla fyra tvärsnittssidor och de sex kombinationerna av tidens periodregel och kontrast. Inkluderar saknade och undantagna i nämnaren. Rapporterar täckning (lokalt, nationellt, båda), tydlig huvudriktning, klassantal och klassbyten 2–5–10 pe per år, regiontyp och Luleå i `audit/national-pattern-final.json`. En klassandel bland alla frågor är inte samma sak som en andel bland jämförbara frågor.
- `--browser`: kontrollerar de fyra tvärsnittssidornas faktiska ikoner, alla parvisa differenser och spann mot enskilda SCB-frågefiler, toleranser, filter och riks-/läns-/kommunval.
- `scripts/time-national-audit.cjs`: verifierar tidssidans faktiska ändpunkter mot regionala SCB-paket samt syntetiska luckor, inklusive icke-publicerade år.
- Den befintliga M1–M3-känslighetsgranskningen från #103 kvarstår som historiskt metodunderlag. Den nya slutliga granskningen utvidgar tidstäckningen till alla valbara slutår och båda periodreglerna.
- Publicerings- och SCB-uppdateringsflödena kör testerna innan publicering. Båda använder `scripts/stage_site.sh`, som säkerställer att de fem analyssidorna, delade skript och katalogen inkluderas. Fristående browser-audit kör samma numeriska och visuella kontroller.

Granskningen ändrar inte SCB:s publicerade värden, de befintliga differensdiagrammen eller klassmodellens beslutströsklar.
