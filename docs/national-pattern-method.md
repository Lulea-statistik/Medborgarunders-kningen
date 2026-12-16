# Riksmönster – metodförslag V1

## Källgranskning av befintlig kod
income.html: 170,180,190; hög minus låg, max minus min, stigande/fallande/blandat.
gender.html: 020 minus 010.
age.html: 030,040,050,060; äldsta minus yngsta, spridning och ordningsmönster.
locality.html: 100,110,120; 120 minus 100 och 110 minus 100 (ej ordinal trend).
time.html: observation() läser 000 per region och år; jämför exakt samma två kalenderår som den lokala kontrasten, inte rikets egna första/senaste år.
scripts/build_site.py: direkt SCB-resultat, provenance och uncertainty; regionpaket per region och år. Använd region 00, aldrig oviktat kommunmedel. Kontrollera faktisk täckning och SCB:s metadata innan produktionsklassning.

## Klassificering
För varje fördefinierad kontrast B-A beräknas d=B-A och konservativt osäkerhetsspann [d-(uA+uB),d+(uA+uB)] från publicerade marginaler. Detta är inte ett formellt 95-procentigt KI för differensen. Ingen oberoendeantagelse. Nationell riktning är tydlig endast om spannet inte innehåller noll. Lokal säkerhet redovisas separat. Saknade marginaler eller värden ger okänt, aldrig noll.
För flergruppsmönster använd samtliga parvisa kontraster i fast kodordning; jämför nationellt tydliga kontraster, flagga lokala motsatta punktskattningar. Redovisa befintlig mönsteretikett separat. För tid används vald kontrast och lokala faktiska år; respektera befintliga metodbrott och undantag.
Storlekslikhet kräver praktisk tolerans, inte enbart överlappande intervall. Testa preliminärt 2, 5 och 10 procentenheter, utan att utse en vetenskapligt given gräns. Redovisa klassbyten och täckning per år, regiontyp och analyssida innan beslut. Bred lokal marginal får inte automatiskt ge grön klass.
Grön: tydlig nationell huvudriktning, samma lokal punktriktning, samma relevanta gruppmönster och absolut differens mellan kontraster inom vald tolerans.
Gul: tydlig nationell huvudriktning, samma lokal punktriktning men avvikande storlek eller gruppmönster.
Röd: tydlig nationell huvudriktning och motsatt lokal punktriktning; ange om lokal riktning är osäker.
Grå: saknade värden/marginaler, otydlig nationell huvudriktning eller lokal exakt noll. Lokal osäkerhet visas även vid grön/gul/röd. Ingen klass innebär bevis för lokal signifikans eller kausal effekt.
Riket inkluderar lokala svar; ingen oberoende replikation. Deltagande kommuner kan variera över tid.

## Nästa etapp
Inventera faktiskt publicerade regionpaket och marginaler, kontrollera metadata, kör toleranskänslighet och syntetiska gränsfall (noll, saknat, motsatt, lika, blandat, olika deltagandeår). Därefter gemensam implementation och webbläsartester. Dölj kolumn vid region 00; tooltip med båda kontraster, marginaler, mönster, år och klassorsak. Sortering/filter. Ingen ändring av befintliga resultat.
