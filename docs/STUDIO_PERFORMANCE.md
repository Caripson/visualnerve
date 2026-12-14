# Prestanda och tillgänglighet i Studio

## Kör samma prov igen

Kör från `frontend` med repots Node- och npm-version. Webbläsarprovet startar en separat Studio-server på port 5292 och skapar egna krypterade provytor. Det laddar varje exporterad Player från en statisk loopback-adress. Välj installationen av Chromium med `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` eller använd Playwrights installerade Chromium.

```sh
VN_PERF_PROFILES=reference,large VN_PERF_OUTPUT=/tmp/studio-browser.json npm run perf:studio
node perf/compare-browser.mjs /tmp/studio-baseline.json /tmp/studio-browser.json
node --expose-gc perf/studio-runtime.mjs > /tmp/studio-runtime.json
npx playwright test --config perf/player-matrix.config.ts
VN_SOAK_OUTPUT_DIR=/tmp/studio-soak npx playwright test --config perf/soak.config.ts
```

För att mäta kompilerad Studio och Player använder samma prestandaprov ett rent stagingbygge och dess fullständiga Git-revision.

```sh
VN_STUDIO_ALPHA_BUILD=/absolute/path/to/staging/public \
VN_STUDIO_ALPHA_REVISION='<full-commit-sha>' \
VN_PERF_PROFILES=reference,large VN_PERF_OUTPUT=/tmp/studio-browser-compiled.json \
  npm run perf:studio
```

Byggmanifestet måste ange den valda revisionen och ett rent källbygge. Editorn öppnas på stagingadressen med lokala svar från byggkatalogen. Playerpaketen byggs med samma katalogs verifierade runtime. Rapporten sparar byggets och mätverktygets revisioner samt SHA-256 för editor, appsida och Playerns runtimebeskrivning. Använd två kompilerade körningar med samma mätinställningar vid jämförelse.

För att prova ett granskat paket i webbläsarmatrisen, importera `tests/fixtures/studio/queue-score.json` i den byggda Studio-versionen. Granska paketet under **Window → Export Player package** och ladda ned ZIP-filen. Kör sedan matrisen med paketet och katalogen från samma bygge.

```sh
VN_PLAYER_MATRIX_ARCHIVE=/tmp/queue-player.zip VN_PLAYER_MATRIX_BUILD=../public \
  npx playwright test --config perf/player-matrix.config.ts
```

Detta kör Chrome, Edge, WebKit och Firefox med det exporterade paketet. Före körningen kontrolleras paketets runtime och filernas SHA-256 mot bygget. Matrisen provar både en separat lokal statisk värd och ZIP-import från disk med HTTP avstängt. Den kontrollerar också att offlineflödet lämnar IndexedDB tom. Om Firefox på macOS saknar en fungerande testprofil, sätt `CFFIXED_USER_HOME` till en tom tillfällig katalog för just provprocessen.

| Profil | Noder | Kopplingar | Sprites |
| --- | ---: | ---: | ---: |
| `reference` | 50 | 75 | 25 |
| `large` | 500 | 750 | 250 |
| `stress` | 1 000 | 1 500 | 500 |

Projekten använder seed 42 och samma 30 sekunders Score-sekvens med ett positionsspår per sprite. Varje mätning passar in hela Charts-vyn och kontrollerar att alla noder, kopplingar och sprites finns i DOM. Varje försök använder en ny webbläsarkontext efter att provprojektet och Player-paketet har förberetts. Filhash, revision, värd, versioner, storlek och inställningar finns i JSON.

Playwright kör normalt fem försök per profil och yta. `VN_PERF_ATTEMPTS`, `VN_PERF_PLAYBACK_MS`, `VN_PERF_CYCLES` och `VN_PERF_CPU_THROTTLE` ändrar repetition, mätfönster, antal Play/Pause/Reset och Chromiums CPU-emulering. `VN_PERF_LINK_STAGE_CHART=1` länkar varje sprite till en egen Chart-nod. `VN_PERF_CPU_PROFILE_DIR` tar separata huvudtrådsprofiler under uppspelning. Kör mätningarna utan andra aktiva webbläsartester. Jämförelseverktyget parar försök i samma ordning för samma projekt och inställningar. Det flaggar en försämring större än 20 procent i minst tre av fem jämförbara försök, även för logisk Score-takt och bildrutecallbackar per sekund. Felaktiga och ofullständiga försök lämnas kvar i rapporten.

Långprovet kör editorn och den paketerade Playern i var sin Chromium-process under 30 minuters väggtid. Vite-servern på port 5294 kör utan filbevakning och liveomladdning. Rapporterna `editor.json` och `player.json` uppdateras varje minut med klockor, heap efter GC och det aktiva antalet Workers. Provet kontrollerar att körningen håller takt och att workern stängs när redigeraren väljer **Stop run** eller Player byter paket. Använd en ny rapportkatalog för varje körning. `VN_SOAK_SECONDS=7 VN_SOAK_SAMPLE_SECONDS=2` ger ett kort prov med samma kontroller.

Använd samma kompilerade bygge för långtidsprovet och alpha. Provet hämtar editorn och Player-runtimen från byggkatalogen och sparar filhasharna tillsammans med byggrevisionen och revisionen för testverktyget. Varje mätpunkt anger också rendererprocessens dokument, DOM-noder och händelselyssnare efter GC.

```sh
VN_STUDIO_ALPHA_BUILD=/absolute/path/to/candidate/public \
VN_STUDIO_ALPHA_REVISION='<full-commit-sha>' \
VN_SOAK_OUTPUT_DIR=/tmp/studio-soak-compiled \
  npx playwright test --config perf/soak.config.ts
```

Ett webbläsarprov kombinerar checkout-kön med Bouncing ball vid seed 42 och samma tresekundershorisont. Det använder webbläsarens vanliga bildrutecallbackar, fördröjer dem med inställningar motsvarande 15, 30, 60 och 120 per sekund och håller dem sedan helt tillbaka under en körning. Workern använder sin ordinarie klocka i alla sex körningar. Provet jämför hela slutläget inklusive modellhändelser, kontakter, Score och Behavior-spår. Det kontrollerar också att klockan uppdateras under körningen utan en enda bildrutecallback och att Replay verifierar varje slutläge. Bildfrekvensen mäts i prestandaproven. [Webbläsarprov](../frontend/tests/studio-e2e/score-replay.spec.ts)

Bakgrundsprovet startar installerad Chrome med en tillfällig profil och växlar mellan två flikar i samma fönster. Webbläsarens `visibilitychange` bekräftar att Studio hamnar i bakgrunden före den första simulerade sekunden och stannar där tills körningen är klar. Provet jämför hela slutläget i förgrund och bakgrund, med och utan **Animate keyframes**, och verifierar Replay efter varje körning. Kör det från `frontend` på en värd med ett skrivbord och en installerad Chrome. [Bakgrundsprov](../frontend/perf/studio-background.spec.ts)

```sh
VN_STUDIO_ALPHA_BUILD=../public \
VN_STUDIO_ALPHA_REVISION="$(git rev-parse HEAD)" \
VN_STUDIO_NATIVE_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  npx playwright test -c perf/studio-background.config.ts
```

## Tolka mätvärdena

- **Redo** i editor mäts från upplåsningsklicket till den första bildrutecallbacken där diagramtiteln, Stage med förväntat antal sprites och Charts syns. Äldre rapporter använde Playwrights avläsning efter att ytorna dök upp. Jämförelseverktyget kräver samma startmätning i båda rapporterna. Player mäts från navigeringsstart och använder den kompilerade fristående spelaren. Editortestet kör utvecklingsversionen av React och Vite med Studio aktiverat.
- **Svarstid** mäts från klickhändelsen till första efterföljande observationsbildruta där transporten visar det nya läget. Playwright klickar de riktiga kontrollerna och rapporterar tidsgränser separat. Det första Play kan inkludera initiering av en Worker och det sparade projektets körning. Redan startade körningar har egna värden i serien.
- **Bildrutecallbackar** och p95-avståndet mellan dem mäter hur regelbundet webbläsaren kan ge huvudtråden utrymme. **Observerade Score-uppdateringar** räknar separata bildrutor som faktiskt blev synliga under samplingen. Score-positionens framsteg per sekund mäts också. Dessa värden kan skilja sig när flera logiska bildrutor passeras mellan publicerade lägen.
- **Kvarvarande JavaScript-heap** i Chrome mäts efter tvingad GC i renderingsprocessen. Node-provet mäter separat heap och RSS för den accelererade körningen. Den rapporterar även solver-tid, adaptertid och schemaläggarens övriga arbete. En låg bildrutetid säger ingenting om modellens determinism, som verifieras mot sparat tillstånd och simuleringsmotorn.

## Referenstest inför release

Fem försök per profil och yta kördes på samma Apple M5 Pro med 24 GiB minne och Chrome 158.0.8127.91 i headless-läge. Vyn var 1 440×900 och CPU kördes utan emulerad nedväxling. Här visar varje cell medianen över fem försök. Svarstiderna för Play, Pause och Reset rapporteras som p95 inom varje försök.

| Profil och yta | Redo, ms | Callbackar/s | p95 mellan callbackar, ms | Observerade Score-uppdateringar/s | Play p95, ms | Pause p95, ms | Reset p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Referens, editor | 998 → 916 | 59,0 → 59,8 | 16,8 → 16,7 | 15,9 → 14,7 | 508 → 297 | 66 → 111 | 41 → 32 |
| Stor, editor | 2 573 → 2 436 | 8,2 → 53,4 | 150,0 → 33,3 | 8,0 → 14,8 | 4 997 → 2 727 | 1 525 → 225 | 202 → 82 |
| Referens, Player | 81 → 73 | 59,7 → 59,7 | 16,8 → 16,7 | 15,9 → 15,1 | 48 → 48 | 33 → 32 | 33 → 32 |
| Stor, Player | 101 → 100 | 59,7 → 59,7 | 16,8 → 16,7 | 15,1 → 15,1 | 48 → 48 | 32 → 31 | 33 → 33 |

Mätserierna jämför `a9e348e` och `a3361cd`. Profileraren visade React-arbete i Chart-noder, kopplingar och Score-rader under uppspelningen. Efter ändringen uppdateras den vanliga diagramvyn när dess diagramdata eller vy ändras. Stage och Score kan fortsätta spela utan att rita om oförändrade Charts. Chart-aktivering, dockning, Score-väntan, paus, förhandsvisning, återställning och den befintliga stora Overview-regressionen verifierades separat. [Före](acceptance/studio-browser-before.json) · [Efter](acceptance/studio-browser-after.json) · [Jämförelse](acceptance/studio-browser-comparison.json)

Jämförelsen flaggade paus i referenseditorn i tre av fem försök. I de nya serierna tog den första pausen efter mätfönstret 83–115 ms. De följande pauserna under samma körning tog 30–34 ms. Tre separata spårningar av den nya revisionen visar att arbetsytans tillståndskontroll tog 57–69 ms när klicket samtidigt registrerade betrodd aktivitet. Efter att Worker fick kommandot tog det 4–11 ms tills statusen ändrades i DOM. Vid omedelbar upprepning tog tillståndskontrollen 22–23 ms. Pausfördröjningen och den synliga Score-frekvensen på omkring 15 uppdateringar per sekund är öppna releasefall. [Paustidens delsteg](acceptance/studio-pause-trace.jsonl)

De provisoriska releasevärdena på en svagare fysisk enhet är 100 ms p95 för lokal respons och 30 bildrutor per sekund för referensuppspelningen. Mätningarna ovan avser utvecklingseditorn och den paketerade Playern på M5 Pro. Baslinjerna används för jämförelse medan de återstående provfallen körs.

I ett separat stressförsök med 1 000 noder, 1 500 kopplingar och 500 sprites kunde både editor och Player starta, pausa och återställa. Editorn nådde 10,9 callbackar per sekund och pausen tog 366 ms. Player nådde 59,6 callbackar per sekund och pausen tog 27 ms. [Stressförsök](acceptance/studio-browser-stress.json)

## Score i väggtid

Fem försök per profil och yta jämförde `a3361cd` och `b714935` på samma M5 Pro och vid 1 440×900 med Chrome 158.0.8127.108. Baslinjens kod hämtades med `git archive` och revisionen verifierades med `git get-tar-commit-id`. Score-klockan följer nu väggtiden vid animerad uppspelning. Studio-editorn kan tillfälligt sampla färre bilder när projektioner köas mellan långsamma bildrutor. Worker-proven kontrollerar att modell, fysik och cues fortfarande behandlas vid sina logiska gränser. Tabellen visar medianen över fem försök. Paus och Reset mäts som p95 inom varje försök.

| Profil och yta | Callbackar/s | p95 mellan callbackar, ms | Observerade Score-uppdateringar/s | Pause p95, ms | Reset p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Referens, editor | 59,9 → 60,0 | 16,8 → 16,8 | 15,2 → 29,8 | 83 → 47 | 32 → 32 |
| Stor, editor | 56,1 → 47,8 | 16,8 → 50,0 | 14,7 → 16,3 | 125 → 127 | 86 → 112 |
| Referens, Player | 59,7 → 59,7 | 16,7 → 16,8 | 14,7 → 29,8 | 32 → 32 | 32 → 33 |
| Stor, Player | 59,7 → 59,7 | 16,8 → 16,8 | 15,1 → 29,9 | 32 → 33 | 32 → 33 |

Jämförelsen flaggade p95 mellan bildrutecallbackar i den stora editorn i samtliga fem försökspar. Den stora editorns uppmätta pauser och återställningar ligger också över det provisoriska responsmålet på 100 ms p95. Kandidaten ligger kvar i dev för vidare renderingsarbete och prov på svagare fysisk hårdvara. [Baslinje](acceptance/studio-browser-pacing-baseline.json) · [Kandidat](acceptance/studio-browser-pacing.json) · [Jämförelse](acceptance/studio-browser-pacing-comparison.json)

## Rendering under uppspelning

Score återanvänder kanalraderna så länge innehåll, markering och dragläge är desamma. Stage återanvänder spriteinnehållet medan positioner och träffytor fortsätter att uppdateras. Explain-redigerarens utkast ligger kvar när Score avancerar. Editorn återanvänder sin vy när valvet uppdaterar tidsgränserna.

Fem försök per profil och yta kördes på Apple M5 Pro med 24 GiB minne och Chrome 158.0.8127.108 vid 1 440×900. Baslinjen var det verifierade git-arkivet för `21fd827`. Kandidaten använde samma arkiv med renderingsändringarna och samma mätharness. Patchens SHA-256 och Player-paketens identiteter finns i råfilerna. Tabellen visar medianen över fem försök. Paus och Reset mäts som p95 inom varje försök.

| Profil och yta | Redo, ms | p95 mellan callbackar, ms | Synliga Score-uppdateringar/s | Logiska Score-bildrutor/s | Pause p95, ms | Reset p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Referens, editor | 827 → 777 | 16,7 → 16,8 | 29,8 → 29,9 | 29,8 → 29,9 | 47 → 34 | 33 → 32 |
| Stor, editor | 2 174 → 2 326 | 49,9 → 33,4 | 15,6 → 16,8 | 30,3 → 29,8 | 119 → 67 | 96 → 67 |
| Referens, Player | 74 → 73 | 16,7 → 16,8 | 29,8 → 29,8 | 29,8 → 29,8 | 32 → 31 | 32 → 32 |
| Stor, Player | 99 → 103 | 16,7 → 16,7 | 29,9 → 29,9 | 29,9 → 29,9 | 32 → 32 | 33 → 32 |

I ett separat startprov blev Stage färdig omkring 60 ms tidigare med valvändringen, medan Playwrights avläsning kom omkring 250 ms senare. Den parade jämförelsen ovan använder webbläsarens markering för båda revisionerna. Jämförelsen flaggade inga försämringar över 20 procent i minst tre av fem par. I den stora editorns fem nya försök var Paus som högst 79,7 ms p95 och Reset som högst 75,4 ms p95. Bildrutetiden i den stora editorn ligger fortfarande över den äldre baslinjen på 16,8 ms. Prov på en svagare fysisk enhet återstår före stabil release. [Före](acceptance/studio-browser-rendering-before.json) · [Efter](acceptance/studio-browser-rendering-after.json) · [Jämförelse](acceptance/studio-browser-rendering-comparison.json)

Efter tre Play/Pause/Reset-cykler var medianen för editorns JavaScript-heap efter GC 29,4 → 31,0 MB i referensprojektet och 87,9 → 86,6 MB i det stora projektet. Player låg på 6,4 → 6,4 MB respektive 9,5 → 9,6 MB. [Heap per cykel och försök](acceptance/studio-browser-rendering-after.json)

### Försök med återanvända linjal- och menyelement

Den 5 december jämfördes ett verifierat git-arkiv från `acc7332` med samma arkiv där Score behöll linjaletiketterna och Window återanvände placeringsalternativen under uppspelning. Projektbytes, Player-runtime och seed var identiska. Fem försök per version kördes på Apple M5 Pro med 24 GiB minne och Chrome 158.0.8127.108, 1 440×900, headless, tre sekunders uppspelning och en transportcykel per försök. Tabellen visar stora editorns p95 i millisekunder.

| Försök | Bildrutecallback före → efter | Reset före → efter |
| ---: | ---: | ---: |
| 1 | 49,8 → 33,3 | 40,6 → 96,8 |
| 2 | 33,4 → 49,9 | 34,8 → 62,1 |
| 3 | 33,4 → 33,4 | 54,2 → 51,6 |
| 4 | 50,0 → 49,9 | 104,1 → 84,5 |
| 5 | 50,0 → 33,4 | 71,0 → 91,7 |

Reset försämrades mer än 20 procent i tre av fem par enligt jämförelseverktyget. Försöket lades åt sidan. Stora editorns bildrutetid och kontroll på en svagare fysisk enhet återstår. [CAR-356](https://linear.app/caripson/issue/CAR-356)

### Försök med CSS-förflyttning på Stage

Ett kort diagnosprov använde det frysta arkivet för `6820222`, stor profil, seed 42 och samma Chrome 158.0.8127.108 på Apple M5 Pro med 24 GiB minne. Två försök per version kördes i ordningen baslinje, kandidat, kandidat, baslinje. Varje försök använde en ny kontext vid 1 440×900, headless utan CPU-emulering, tre sekunders uppspelning och en Play/Pause/Reset-cykel. Kandidaten behöll de sparade CSS-positionerna för sprites med positionsspår och flyttade dem med `translate` under uppspelning. CDP mätte layout och stilberäkning under uppspelningsfönstret.

| Försök | Version | p95 mellan bildrutecallbackar, ms | Layout totalt, ms | Stilberäkning totalt, ms | Reset, ms |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | Baslinje | 50,0 | 40,1 | 8,7 | 31,4 |
| 2 | Kandidat | 49,9 | 38,2 | 10,9 | 95,5 |
| 3 | Kandidat | 49,9 | 38,6 | 11,2 | 51,1 |
| 4 | Baslinje | 50,0 | 43,2 | 9,5 | 63,4 |

Alla fyra försöken hade 52 layoutberäkningar och cirka 17 synliga Score-uppdateringar per sekund vid cirka 30 logiska bildrutor per sekund. Webbläsarens spritegeometri följde det sparade positionsspåret i båda versionerna. Paus och Reset fungerade, och efter Stopp gick det att välja samma sprite med klick och få tangentbordsfokus. Försöket lades åt sidan eftersom den lilla minskningen i layoutarbete gav samma bildrutetider. Det korta provet är ett diagnostiskt underlag inför nästa ändring. [CAR-356](https://linear.app/caripson/issue/CAR-356)

## Kompilerad staging-editor

Fem parade försök jämförde de kompilerade byggena från `6820222` och `6538b96`. På Apple M5 Pro med 24 GiB minne och Chrome 158.0.8127.108 öppnades den ordinarie staging-adressen i en ny headless-kontext för varje försök. Playwright levererade de frysta statiska filerna lokalt till samma HTTPS-origin. Vyn var 1 440×900 utan CPU-emulering. Samma stora projekt med seed 42 spelades i tre sekunder och körde tre Play/Pause/Reset-cykler. Alla 500 noder, 750 kopplingar och 250 sprites verifierades i DOM. Körningen hade en Worker under uppspelning och noll efter Stopp. Alla webbläsaranrop besvarades med lokala filer, och försöken slutfördes utan sidfel.

| Mått | `6820222` | `6538b96` |
| --- | ---: | ---: |
| Redo, ms | 962 | 969 |
| Callbackar/s | 52,3 | 53,2 |
| p95 mellan bildrutecallbackar, ms | 33,4 | 33,4 |
| Synliga Score-uppdateringar/s | 17,3 | 17,0 |
| Logiska Score-bildrutor/s | 29,9 | 29,7 |
| Play p95, ms | 1 087 | 1 244 |
| Pause p95, ms | 79,4 | 38,6 |
| Reset p95, ms | 51,5 | 71,8 |
| Heap efter tre cykler, MB | 58,61 | 58,66 |

Tabellen visar medianen över fem försök. För Play, Pause och Reset är varje försöks p95 det högsta av tre uppmätta värden. Den lägre synliga Score-takten kvarstår i den kompilerade editorn. Reset var det enda mått som försämrades med mer än 20 procent i minst tre av fem par, i försök 2, 3 och 5. Prestandakravet inför stabil release är öppet. Prov på en svagare fysisk enhet återstår. [Råserier, byggrevisioner och filhashar](acceptance/studio-browser-compiled-staging.json)

Ett uppföljande diagnosprov delade upp tolv Reset i de två byggena. Från klick till utskick tog det 16,5–55,3 ms, från utskick till Workerns återställda läge 1,7–2,1 ms och från svar till bilden med Ready 2,1–19,5 ms. Mätningen pekar ut fasen före Worker-kommandot som nästa område att undersöka. Det kortare diagnosprovet fastställer ingen orsak till regressionsflaggan. [Reset per fas](acceptance/studio-browser-compiled-staging.json)

Ytterligare sex Reset i det frysta staging-bygget `6538b96` mätte IndexedDB och Chromium samtidigt. Reset köade en lästransaktion för valvets behörighetskontroll 0,2–0,3 ms efter klicket. IndexedDB levererade läsresultatet efter 7,1–47,0 ms. Transaktionen avslutades 0,1–0,2 ms senare och Worker-kommandot skickades efter ytterligare 0,1 ms. Aktivitetsskrivningarna som registrerades under Paus slutfördes före Reset. Chromium tog emot läsbegäran i webbläsarprocessen efter 0,258–0,328 ms och levererade svaret till renderingsprocessen 0,27–0,35 ms efter att ett renderingspass hade delat upp sidan i lager. Tidsordningen lämnar öppet hur mycket av väntan som berodde på IndexedDB, meddelandeschemaläggningen mellan processerna eller renderingen. [Valvets behörighetskontroll vid Reset](acceptance/studio-browser-compiled-staging.json)

Ett avgränsat diagnosprov på samma frysta bygge jämförde normal visning med att hoppa över rendering av innehållet i Charts via `content-visibility: hidden`. Fyra nya kontexter kördes i ordningen synlig, dold, dold, synlig. Samtliga behöll 500 noder, 750 kopplingar och 250 sprites i DOM samt samma panelmått. Vid tre sekunders uppspelning sjönk p95 mellan bildrutecallbackar från 33,4 till 16,7 ms i båda jämförelserna. Antalet synliga Score-uppdateringar steg från 16,9–17,3 till 29,8–29,9 per sekund medan den logiska takten låg omkring 30 i båda lägena. Klick till Worker vid Reset tog 14,4–19,1 ms med Charts synligt och 15,8–17,5 ms med innehållet dolt. Hela Reset tog 26,5–28,8 ms respektive 30,5–33,5 ms. Resultatet visar var uppspelningsarbete kan undersökas vidare. Reset-flaggan från femparsjämförelsen och prestandakravet inför stabil release kvarstår. [Diagnosprov per körning](acceptance/studio-browser-compiled-staging.json)

Ett motsvarande prov behöll Charts synligt och satte `contain: paint` på diagrammets renderingsyta. Nodens träffyta, storlek och position vid anpassning till vyn var desamma. Med `contain: paint` låg p95 mellan bildrutecallbackar kvar på 33,3–33,4 ms och Score visade 16,8–16,9 uppdateringar per sekund mot 16,9–17,3 med ordinarie visning. Provet gav ingen mätbar förbättring av den synliga takten. [Prov med `contain: paint`](acceptance/studio-browser-compiled-staging.json)

I ett nytt prov med Charts synligt fick renderingsytan `will-change: transform`. Fyra försök med ordinarie och ändrad rendering verifierade nodens träffyta och geometri efter anpassning till vyn. P95 mellan bildrutecallbackar gick från 50,0 ms i båda ordinarie körningarna till 16,8 och 16,7 ms. Score visade 17,3 respektive 17,0 uppdateringar per sekund med ordinarie CSS och 30,0 respektive 29,9 med ändringen. Reset varierade mellan 24,9 och 34,0 ms över de fyra försöken. Chromiums lagerdata gav ingen säker förklaring till skillnaden. [Prov med `will-change: transform`](acceptance/studio-browser-compiled-staging.json)

Fem nya parade försök jämförde de kompilerade byggena från `5c3b9b4` och `310a999` med samma utrustning, stora projekt och tre Play/Pause/Reset-cykler per försök. Charts var synligt och webbläsaren verifierade den byggda CSS-regeln i kandidaten. Varje försök hade en Worker under uppspelning och noll efter Stopp. Tabellen visar medianen över fem försök.

| Mått | `5c3b9b4` | `310a999` |
| --- | ---: | ---: |
| Redo, ms | 1 006 | 981 |
| Callbackar/s | 52,8 | 60,2 |
| p95 mellan bildrutecallbackar, ms | 33,4 | 16,7 |
| Synliga Score-uppdateringar/s | 16,9 | 29,9 |
| Logiska Score-bildrutor/s | 29,8 | 29,9 |
| Play p95, ms | 1 110,3 | 965,4 |
| Pause p95, ms | 87,6 | 32,1 |
| Reset p95, ms | 62,6 | 32,5 |
| Heap efter tre cykler, MB | 58,58 | 58,82 |

Kandidaten visade omkring 30 Score-uppdateringar per sekund i alla fem försök. Inget uppmätt mått försämrades mer än 20 procent i något försökspar. Provet täcker den stora editorn i Chrome på M5 Pro. Safari, fysisk mobil och en svagare fysisk värd återstår inför stabil release. [Råserier, byggrevisioner och filhashar](acceptance/studio-browser-compiled-staging.json)

Fem ytterligare par jämförde `310a999` med `aa9d694` i installerad Chrome 158.0.8127.108 på samma M5 Pro. Den stora editorn hade 500 noder, 750 kopplingar och 250 sprites i 1 440 × 900. Varje försök körde tre sekunders uppspelning och tre Play/Pause/Reset-cykler utan CPU-emulering. Medianen för synliga Score-uppdateringar var 29,95 per sekund för båda byggena. Medianen för bildrutornas p95 gick från 16,8 till 16,7 ms, Paus från 31,2 till 32,2 ms och Reset från 32,1 till 32,8 ms. Heap efter tre cykler gick från 58,80 till 58,98 MB. Inget av nio mått överskred gränsen i minst tre jämförbara par. En Worker var aktiv under uppspelning och noll efter Stopp. [Jämförelse per försök och byggidentitet](acceptance/studio-browser-compiled-aa9d694.json)

I samma kandidat gav fyra körningar i installerad Chrome samma slutläge vid tick 9 000 och verifierad Replay. Webbläsarens synlighetshändelse bekräftade ett verkligt flikbyte för bakgrundskörningarna innan första simulerade sekunden. Provet körde aktiv flik och bakgrundsflik med nyckelbildsanimation på och av. [Bakgrundsprov](acceptance/studio-native-background-aa9d694.json)

### Belastning i det kompilerade bygget `ea20771`

Fem parade försök jämförde de rena byggena `aa9d694` och `ea20771` med 500 noder, 750 kopplingar och 250 animerade sprites. Båda byggena kördes i installerad Chrome 158.0.8127.108 på Apple M5 Pro med 24 GiB minne och 1 440 × 900. Det tidigare referensprovet använde Chrome 158.0.8127.91. Varje försök använde seed 42, samma projektfil, tre sekunders uppspelning och tre Play/Pause/Reset-cykler utan CPU-emulering.

I den parade jämförelsen låg synliga Score-uppdateringar på cirka 29,92 per sekund i båda byggena. Medianen för bildrutornas p95 var 16,7 ms i båda. Paus gick från 31,8 till 32,4 ms p95, Reset från 32,4 till 32,5 ms och rendererheapen efter tre cykler från 58,96 till 59,07 MB. Ett av fem Play-par överskred gränsen på 20 procent. Inget mått överskred den i minst tre par.

Två försök vardera med referens- och stressprofilen verifierade belastning från 25 till 500 animerade sprites i `ea20771`. Tabellen visar medianen per profil.

| Noder / kopplingar / sprites | Redo, ms | Första Play, ms | Synliga Score-uppdateringar/s | Bildrutetid p95, ms | Paus / Reset p95, ms | Heap efter GC, MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 / 75 / 25 | 299,2 | 129,9 | 29,74 | 16,7 | 28,7 / 33,1 | 19,65 |
| 500 / 750 / 250 | 968,7 | 965,5 | 29,92 | 16,7 | 32,4 / 32,5 | 59,07 |
| 1 000 / 1 500 / 500 | 1 800,3 | 2 032,7 | 30,18 | 16,7 | 40,1 / 33,0 | 102,64 |

Alla försök verifierade samtliga noder, kopplingar och sprites i webbläsaren samt att **Stop run** avslutade körningens Worker. **Stop run** tog 24,6 och 26,0 ms i stressprovet. Tresekundersprovet beskriver redigeraren på M5 Pro. Mätning på den utsedda svagare fysiska enheten återstår. [Råserier, byggidentiteter och jämförelse](acceptance/studio-browser-compiled-ea20771.json)

Fem alternerande par jämförde `5dfb05f` och `734da4c` i installerad Chrome 158.0.8127.108 på samma M5 Pro. Det kompilerade provet använde 500 noder, 750 kopplingar och 250 sprites vid 1 440 × 900. Varje försök spelade i tre sekunder och körde tre Play/Pause/Reset-cykler med seed 42. Bildrutetidens median av p95 var 16,7 ms i båda byggena och redigeraren visade omkring 30 Score-uppdateringar per sekund. Medianen för Paus gick från 36,9 till 36,0 ms p95 och Reset från 37,1 till 37,2 ms. Heap efter tre cykler gick från 59,14 till 59,11 MB. Jämförelsen gav noll flaggor vid gränsen 20 procent i minst tre par. [Mätserie från `734da4c`](acceptance/studio-browser-compiled-734da4c.json)

### Kompilerad Studio och Player på `b09cd63`

Det gemensamma mätverktyget jämförde de rena byggena `734da4c` och `b09cd63` i Chrome 158.0.8127.109 på Apple M5 Pro med 24 GiB minne. Fem försök per profil och yta slutfördes för respektive bygge. Varje försök använde 1 440 × 900 utan CPU-emulering, tre sekunders uppspelning och tre Play/Pause/Reset-cykler. Den syntetiska projektfilens och det paketerade innehållets SHA-256 var desamma mellan byggena per profil. Tabellen visar medianen över fem försök. Varje försöks p95 för Play, Pause och Reset beräknas över tre cykler.

| Profil och yta | Redo, ms | Play p95, ms | Pause / Reset p95, ms | Bildrutetid p95, ms | Synliga Score-uppdateringar/s | Heap efter GC, MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Referens, editor | 285 → 292 | 87 → 91 | 30 / 34 → 30 / 33 | 16,7 → 16,7 | 29,57 → 29,57 | 19,52 → 19,56 |
| Referens, Player | 73 → 76 | 48 → 48 | 32 / 32 → 32 / 32 | 16,7 → 16,7 | 29,87 → 29,86 | 6,62 → 6,66 |
| Stor, editor | 943 → 1 015 | 919 → 1 083 | 36 / 37 → 36 / 36 | 16,7 → 16,7 | 29,92 → 29,88 | 59,07 → 59,15 |
| Stor, Player | 104 → 113 | 48 → 48 | 32 / 32 → 32 / 32 | 16,7 → 16,8 | 29,88 → 29,88 | 9,81 → 9,87 |

Ingen av jämförelsens åtta tids- och frekvensmått passerade försämringsgränsen i minst tre av fem par. I det stora projektet steg **Redo** för Player över gränsen i två par och **Play** för editorn i två par. Starttiden för ett stort projekt och prov på en svagare fysisk enhet återstår inför release. Underlaget behåller mått per försök och heap per mätpunkt. [Kompilerad jämförelse från `b09cd63`](acceptance/studio-browser-compiled-b09cd63.json)

Ett separat prov i installerad Chrome med ett faktiskt flikbyte jämförde förgrund och bakgrund, med och utan nyckelbildsanimation. Kandidatens första prov avbröts när bakgrundsfliken blev synlig före slutavläsningen. Baslinjen och kandidatens omkörning passerade alla fyra körningar. Inom varje bygge stämde hela sluttillståndet vid tick 9 000 och Replay passerade. Vid de godkända bakgrundskörningarna blev fliken dold före tick 320. [Bakgrundsprov på `b09cd63`](acceptance/studio-native-background-b09cd63.json)

### Första Play på `515e0cb`

Första Play i det stora projektet tog 928–942 ms i ett instrumenterat prov på `b09cd63`. Det tog 884–911 ms från klicket tills Workern skapades. Revision `515e0cb` läser sparat Studio-innehåll, simuleringsmodell, Behavior-källor och titlar för länkade Stage-noder i samma valvtransaktion som behörighetskontrollen. Starten jämför sedan innehållet med körningens fångade värden.

En jämförelse av de rena kompilerade byggena körde fem försök per profil och yta i Chrome 158.0.8127.109 på M5 Pro, 24 GiB, 1 440 × 900. Varje försök använde en ny webbläsarkontext, en första Play, en sekund uppspelning och en Pause/Reset. Första Play mättes från klick till att statusen **Playing** visades.

| Profil och yta | Median före → efter | Kandidatens fem mätningar |
| --- | ---: | ---: |
| Referens, editor | 115 → 57 ms | 51–99 ms |
| Referens, Player | 48 → 48 ms | 45–49 ms |
| Stor, editor | 945 → 634 ms | 626–643 ms |
| Stor, Player | 48 → 48 ms | 47–50 ms |

Samtliga 40 försök slutfördes och jämförelsen gav noll regressionsflaggor. I två kompletterande prov med det stora projektet tog första Play 413–417 ms på baslinjen och 79–89 ms på kandidaten när testet väntade på **Saved** och ytterligare 1,2 sekunder efter **Fit view**. Med 250 spritelänkar till var sin Chart-nod tog två försök 914–936 ms före och 750–753 ms efter när testet använde **Saved** som startvillkor. Den återstående fördröjningen direkt efter **Fit view** behöver undersökas i sparflödet. Mätning på den utsedda svagare fysiska enheten återstår. [Startmätningar per försök](acceptance/studio-start-admission-515e0cb.json)

### Kamerasparning på `6b914d1`

En sparning som enbart gäller den lokala 2D-vyn uppdaterar diagrammets viewport och revision i en transaktion. Process Simulator behåller samma modell på den nya diagramrevisionen. Kameran ligger kvar i autosparningskön som används för övriga ändringar och API-kommandon. Två täta kameraflyttar går genom den avgränsade skrivningen. Kameran följer med vid full sparning när en tidigare ändring har en kvarstående osparad version.

Fem försök per profil och yta jämförde `515e0cb` och `6b914d1` i Chrome 158.0.8127.109 på M5 Pro, 24 GiB, vid 1 440 × 900. Provflödet var första Play efter **Fit view**, en sekund uppspelning och en Pause/Reset i ny kontext. Jämförelseverktyget gav noll regressionsflaggor i de 40 försöken.

| Profil och yta | Första Play, median före → efter | Redo efter upplåsning, median före → efter |
| --- | ---: | ---: |
| Referens, editor | 81 → 48 ms | 308 → 322 ms |
| Referens, Player | 47 → 46 ms | 82 → 81 ms |
| Stor, editor | 719 → 329 ms | 1 068 → 1 225 ms |
| Stor, Player | 48 → 50 ms | 117 → 120 ms |

I den stora editorn tog **Fit view** 323 → 229 ms i median fram till verifierad diagramvy. Vid två separata diagnosstarter i kandidaten tog det 272–274 ms från Play-klicket tills Workern skapades. Den kvarvarande väntan är mätt på M5 Pro. Prov på en svagare fysisk enhet återstår. [Kameramätningar per försök](acceptance/studio-viewport-save-6b914d1.json)

### Samlad arbetsyteläsning på `620ff2e3`

Arbetsytan samlar ändringsnotiser medan lokala sparningar väntar. När skrivkön har tömts räcker en läsning av diagram, ägare och inställningar för de notiserna. En ny notis under läsningen utlöser en ny kontroll. Stängning eller byte av arbetsytans session avbryter uppdateringen. [Prov för sparning och senare revisioner](../frontend/tests/workspace-sync.test.ts)

Fem försök per profil och yta jämförde de rena kompilerade byggena `4e7a41ca` och `620ff2e3` i Chrome 158.0.8127.109 på M5 Pro med 24 GiB minne och 1 440 × 900. Provflödet var första Play efter **Fit view**, en sekund uppspelning och en Pause/Reset i ny kontext.

| Profil och yta | Första Play, median före → efter | Min–max i kandidaten |
| --- | ---: | --- |
| Referens, editor | 46,3 → 47,1 ms | 32,2–48,6 ms |
| Stor, editor | 274,3 → 202,3 ms | 194,8–209,1 ms |
| Stor, Player | 47,7 → 48,0 ms | 47,0–49,7 ms |

Samtliga 40 försök slutfördes utan regressionsflaggor. I de separata diagnosproven före ändringen kördes två arbetsyteläsningar mellan Play-klicket och Worker-start. På kandidaten kördes en i vart och ett av tre försök. Workern skapades efter 165–180 ms i kandidatens diagnosprov. Mätning på den utsedda svagare fysiska enheten återstår. [Mätserie från `620ff2e3`](acceptance/studio-workspace-refresh-620ff2e3.json)

### Första Play med Chart-länkade sprites

På upplåst Studio efter **Fit view** tog första Play i `93bb270f` 204,3 ms i median med 250 fristående sprites och 299,8 ms med 250 sprites länkade till varsin Chart-nod. Projektet hade 500 noder och 750 kopplingar i båda fallen. Varje mätserie bestod av fem försök per variant och yta i Chrome 158.0.8127.109 på M5 Pro vid 1 440 × 900.

Försöksbygget `a7f22df4` hämtade de länkade noderna i parallella omgångar inom samma valvtransaktion. Medianen blev 208,5 ms utan länkar och 297,3 ms med länkar. Skillnaden med länkar låg inom spridningen mellan körningarna, och försöksändringen togs bort. I Player låg medianerna mellan 47 och 49 ms. Provet omfattade en sekund uppspelning och en Pause/Reset efter varje start. Alla försök klarade de automatiska regressionskriterierna. Prestandakravet behöver fortfarande provas på den utsedda svagare fysiska enheten. [Försök och byggrevisioner](acceptance/studio-linked-stage-start-a7f22df4.json) · [CAR-356](https://linear.app/caripson/issue/CAR-356)

### Upplåsning och laddning av Studio

I `3c78517e` hämtas noder, kopplingar, data och simuleringsmodell parallellt inom samma valvtransaktion. Studio-ingången börjar ladda Studio-koden efter att valvet har öppnats, medan editorn läser projektet. Vanliga Charts laddar fortfarande sin vanliga editor utan Studio-koden.

Fem försök per profil och yta jämförde de rena kompilerade byggena `b29a5075` och `3c78517e` i Chrome 158.0.8127.109 på M5 Pro med 24 GiB minne och 1 440 × 900. För det stora projektet gick medianen från 1 017 till 989 ms från upplåsningsklicket tills diagramtiteln, Charts och Stage med 250 sprites syntes. Kandidatens intervall var 981–1 051 ms. Referenseditorns median gick från 290 till 304 ms. Samtliga 40 försök slutfördes utan regressionsflaggor.

I två separata diagnosprov på det stora projektet började begäran för Studio-koden efter 523–526 ms på baslinjen och efter 84 ms på kandidaten. Den sista observerade dekrypteringen avslutades efter 516–518 ms respektive 518–520 ms. Diagnosproven gav ungefär samma totala öppningstid i båda byggena. Ett försök med paketerad valvläsning i omgångar om åtta gav 1 021 ms i median och togs bort i `b5936148`. [Mätserier och diagnosprov](acceptance/studio-unlock-3c78517e.json)

### Valvläsning vid upplåsning och första Play

Chrome 158.0.8127.109 jämförde de rena kompilerade byggena `950324d7` och `c3cbb5c3` på M5 Pro med 24 GiB minne och 1 440 × 900. Provprojekten använde seed 42. Varje profil och yta kördes fem gånger med tre Play/Pause/Reset-cykler. Referensprojektet provades vid normal CPU-hastighet och både referensprojektet och det stora projektet provades med 4× CPU-begränsning.

Editorn använder webbläsarens bytebaserade Base64-funktioner när de finns. Läsningen kontrollerar fortfarande tillåtet alfabet, bytegränser och att en ny kodning ger exakt den sparade strängen. Koden som skriver om poster vid byte av innehållsnyckel laddas när nyckelbytet begärs. [Base64 i webbläsaren](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Uint8Array/fromBase64)

| CPU och editorprofil | Redo, ms | Första Play, ms | Pause p95, ms | Reset p95, ms |
| --- | ---: | ---: | ---: | ---: |
| Normal, referens | 301 → 304 | 48 → 45 | 33 → 32 | 34 → 33 |
| 4× begränsning, referens | 1 073 → 835 | 392 → 274 | 35 → 33 | 35 → 35 |
| 4× begränsning, stor | 3 842 → 3 046 | 1 508 → 1 126 | 107 → 108 | 113 → 65 |

Samtliga 60 försök slutfördes utan regressionsflaggor. Tabellen visar medianen över fem försök. Player hade samma runtime-ID i båda byggena och det stora paketets första Play tog 82 ms i båda fallen med 4× CPU-begränsning. Den stora editorns första Play och Pause ligger fortfarande över 100 ms i det emulerade provet. En vald svagare fysisk enhet återstår. [Mätserier per försök](acceptance/studio-vault-performance-c3cbb5c3.json) · [CAR-356](https://linear.app/caripson/issue/CAR-356)

## Stora vanliga Charts-diagram

Provet jämför det vanliga `/app/` i en byggd kandidat med den arkiverade `b1b1c21`-redigeraren från [återgångsprovet](acceptance/studio-release-rollback.md#reproduce). Det verifierar den arkiverade staging-sidan och editorns SHA-256, samt kandidatens fullständiga revision i ett rent byggmanifest. Båda byggena läses lokalt från sina egna frysta kataloger. Provdiagrammet har 500 noder och 750 kopplingar och saknar Studio-data. Varje försök kontrollerar att samtliga noder och kopplingar finns efter **Fit view** och att **Enter** väljer en fokuserad nod med bibehållet fokus.

```bash
cd frontend
VN_ORDINARY_BASELINE_DIR=/absolute/path/to/archived/staging-root \
VN_STUDIO_ALPHA_BUILD=/absolute/path/to/candidate/public \
VN_STUDIO_ALPHA_REVISION='<full-commit-sha>' \
VN_PERF_OUTPUT=/tmp/studio-ordinary-charts.json \
  npx playwright test -c perf/ordinary-charts.config.ts
```

Ange kandidatens fullständiga Git-SHA i `VN_STUDIO_ALPHA_REVISION`. Välj installerad Chrome med `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Använd `VN_PERF_ATTEMPTS=1` för ett snabbt prov av båda byggena. Standardkörningen gör fem par och flaggar en försämring större än 20 procent i minst tre par. Kör utan andra aktiva webbläsarprov för jämförbara tider.

I fem parade försök på Apple M5 Pro med Chrome 158.0.8127.108 vid 1 440 × 900 passerade `16fa58c` samtliga import-, vy- och tangentbordsprov. Tabellen visar medianen per bygge. P95 för tangentbordsval beräknas över åtta val per försök. **Fit view** mäts tills hela diagrammet är synligt och vyn har varit oförändrad under tre bildrutecallbackar.

| Mått | `b1b1c21` | `16fa58c` |
| --- | ---: | ---: |
| Import till första synliga nod, ms | 141,1 | 148,7 |
| Fit view, ms | 94,9 | 111,8 |
| Tangentbordsval p95, ms | 68,8 | 63,4 |
| Rendererheap efter skräpinsamling, MB | 51,14 | 51,39 |

**Fit view** överskred gränsen på 20 procent i två av fem par. Inget mått flaggades. Prov på en svagare fysisk enhet återstår. [Mätserie från `16fa58c`](acceptance/studio-ordinary-charts-16fa58c.json)

Fem nya par med `b1b1c21` och `734da4c` använde samma stora vanliga diagram. Medianen gick från 152,0 till 151,7 ms för import, från 152,1 till 160,2 ms för **Fit view** och från 58,0 till 63,4 ms för tangentbordsvalets p95. Heap efter GC gick från 48,39 till 48,84 MB. Alla tio försök verifierade 500 noder, 750 kopplingar och valt nodfokus. Jämförelsen gav noll flaggor. [Mätserie från `734da4c`](acceptance/studio-ordinary-charts-734da4c.json)

Den 12 december jämfördes arkiverade `b1b1c21` med kompilerade `b09cd63` i fyra serier om fem alternerande par på Apple M5 Pro, Chrome 158.0.8127.109 och 1 440 × 900. Samtliga 40 försök verifierade 500 noder, 750 kopplingar och tangentbordsval med bibehållet fokus. Ingen serie flaggade import, tangentbordsval eller rendererheap.

| Serie | Median för **Fit view**, baslinje → kandidat | Par över 20 procent |
| --- | ---: | ---: |
| Ordinarie prov | 150,8 → 220,8 ms | 3 av 5 |
| Ordinarie omkörning | 165,1 → 103,4 ms | 1 av 5 |
| Diagnos direkt efter import | 147,7 → 134,3 ms | 1 av 5 |
| Diagnos med 650 ms mellan importmätning och Fit | 94,7 → 94,4 ms | 0 av 5 |

Det första utfallet klassas som en regressionsflagga. Omkörningen bekräftade inte flaggan. I diagnosen efter väntan ändrades vyn senast 42,8–46,2 ms efter klicket i båda byggena. Alla objekt fanns i DOM redan vid klicket även i den omedelbara diagnosen. Skillnaderna mellan serierna lämnar tidpunkten direkt efter import öppen för kontroll i releasebygget och på den utsedda svagare enheten. [Mätserie från `b09cd63`](acceptance/studio-ordinary-charts-b09cd63.json)

Fem alternerande par av vanliga Charts med arkiverade `b1b1c21` och kompilerade `6b914d1` verifierade 500 noder, 750 kopplingar och tangentbordsval med bibehållet fokus. Medianen för **Fit view** gick från 113,1 till 101,6 ms. Ett av fem par överskred gränsen på 20 procent. Ingen av tids- eller heapjämförelserna flaggades. [Mätserie från `6b914d1`](acceptance/studio-viewport-save-6b914d1.json)

Fem par med samma arkiverade `b1b1c21` och kompilerade `620ff2e3` verifierade alla 500 noder och 750 kopplingar. Medianen var 152,4 → 152,0 ms för import, 158,4 → 99,0 ms för **Fit view** och 58,0 → 60,4 ms för tangentbordsvalets p95 med bibehållet fokus. Heap efter GC var 48,40 → 48,73 MB. Ingen jämförelse flaggades. [Mätserie från `620ff2e3`](acceptance/studio-workspace-refresh-620ff2e3.json)

Fem par med arkiverade `b1b1c21` och kompilerade `3c78517e` verifierade också alla 500 noder och 750 kopplingar med Studio avstängt. Medianen var 159,4 → 155,6 ms för import, 166,8 → 99,0 ms för **Fit view** och 66,1 → 68,8 ms för tangentbordsvalets p95 med bibehållet fokus. Ingen jämförelse flaggades. [Mätserie från `3c78517e`](acceptance/studio-unlock-3c78517e.json)

## Körningscykler och fysik

Browserprovet slutförde 100 Play/Pause/Reset i samma session för var och en av editor och Player. Editorns rendererheap efter GC gick från 28,5 MB före uppspelning till 34,5 MB efter cykel 100. Player gick från 4,8 till 6,8 MB. Efter första cykeln var värdena 29,1 respektive 6,2 MB. [Browsercykler](acceptance/studio-browser-lifecycle.json)

Den kompilerade Studio-sviten kör också 100 cykler med fysik och en riktig Stage-aktivering i varje cykel. Provet kontrollerar att Behavior-hanteraren körs en gång, att återställning tömmer indatajournalen och återställer bilden samt att **Stop run** stänger den enda simuleringsworkern. Det sparade projektet jämförs före och efter körningen. [Cykelprovet](../frontend/tests/studio-e2e/score-replay.spec.ts)

Node 22.23.5 körde 100 separata start-, paus-, återställnings- och stängningscykler genom den riktiga Studio-schemaläggaren. Fysikprovet använde tre fasta hinder och fem försök per belastning. Solvertid anges som medianen av p95 per fysiksteg. Schematiden avser arbetet som krävdes för att avancera 20 logiska sekunder, inklusive solvern.

| Dynamiska cirklar | Totalt antal kroppar | Schematid, ms | Solversteg p95, ms |
| ---: | ---: | ---: | ---: |
| 10 | 13 | 29,5 | 0,026 |
| 32 | 35 | 124,2 | 0,113 |
| 61 | 64 | 263,0 | 0,243 |

Vid 65 och 103 kroppar avvisade dokumentvalideringen körningen med 413 och Studio-runtime avvisade den på samma gräns. Provet på 64 kroppar körde 30 logiska minuter på 22,7 sekunder väggtid, med 108 000 fasta fysiksteg. Det slutliga modellresultatet stämde exakt med en oberoende körning i den befintliga simuleringsmotorn. Score-, Behavior- och kontaktspår stannade vid sina fasta gränser. Node-heapen efter GC var 11,3 MB före körningen, 13,3 MB vid horisonten och 10,2 MB efter återställning och stängning. RSS låg då kvar på 148,9 MB jämfört med 123,8 MB före provet. [Worker och fysik](acceptance/studio-runtime-baseline.json)

### Fysik i Studio och Player

Webbläsarprovet använder samma tre belastningsnivåer som runtimeprovet. Hinder och cirklar placeras i en Stage-ram. Alla kroppar har en synlig sprite. Tre försök per yta mäter bildrutecallbackar, layout, stilberäkning samt tiden för Play, Pause och Reset. Provet kontrollerar att en ritad boll flyttar sig och återgår till öppningsläget, att editorns **Stop run** stänger dess Worker och att varje körning når exakt samma fysiktillstånd vid 15 000 tick. I Node-provet körs också en separat variant med en räknare för kontaktstart på varje boll. Den mäter behandlingen av kontaktbatchar separat från solvern och jämför fysiktillståndet med körningen utan kontaktmanus.

Kör kommandot för varje önskad CPU-inställning med separat rapportfil. `VN_PERF_ATTEMPTS` väljer antal försök och `VN_PERF_CPU_THROTTLE` använder Chromiums emulering.

```sh
VN_STUDIO_ALPHA_BUILD=/absolute/path/to/staging/public \
VN_STUDIO_ALPHA_REVISION='<full-commit-sha>' \
VN_PERF_PHYSICS=1 VN_PERF_CPU_THROTTLE=4 \
VN_PERF_OUTPUT=/tmp/studio-physics-browser-4x.json npm run perf:studio
node --expose-gc perf/studio-runtime.mjs > /tmp/studio-runtime.json
```

Webbläsarrapporten sparar huvudtrådens layout, stilberäkning och skripttid för mätfönstret. Node-rapportens kontakttid omfattar körning av Studio Behaviors för de kontakter solvern levererat. Den ingår även i Node-rapportens övriga schemaläggartid. Tiderna beskriver respektive provmiljö.

Det rena bygget `8fb590de` passerade 36 körningar i installerad Chrome 158.0.8127.109 på M5 Pro med 24 GiB. Vid högsta provbelastningen gav 4× CPU-emulering en median av bildrutetidens p95 på 16,8 ms i båda ytorna. En editorkörning nådde 33,2 ms. Medianerna för Play, Pause och Reset var 86,4, 34,7 och 32,5 ms i editorn och 59,7, 25,0 och 29,7 ms i Player. Sluttillståndet vid varje belastning matchade exakt mellan ytor och CPU-inställningar.

Vid 64 kroppar var medianen av fem Node-försöks p95 0,243 ms per solversteg och 0,020 ms per kontaktbatch med ett Behavior per boll. Slutläget för fysiken matchade motsvarande körningar utan Behavior. Kroppsgränsen är 64 i det provade bygget. Råserier och filhashar för bygget och provkoden finns i **Fysikbelastning i Studio och Player på 8fb590de** i Linear. Fysiskt prov på den utsedda svagare datorn återstår. [CAR-356](https://linear.app/caripson/issue/CAR-356)

### 30 minuter i webbläsaren

Referensprojektet kördes i editor och paketerad Player från `b714935` i separata Chrome 158.0.8127.108-processer. Varje yta gav 31 mätpunkter under uppspelningen. Simuleringen gick cirka 1 800,04 s respektive 1 800,01 s under drygt 1 800 s väggtid. Samma körningsworker fanns kvar under hela provet och antalet gick till noll efter **Stop run** respektive paketbyte. Inga sidfel registrerades.

| Yta | Heap före körning, MB | Heap minut 5–30, MB | Heap vid 30 min, MB | Heap efter avslut eller paketbyte, MB |
| --- | ---: | ---: | ---: | ---: |
| Editor | 28,4 | 31,9–36,0 | 34,0 | 31,2 |
| Player | 4,8 | 8,3–9,7 | 8,4 | 6,6 |

Rendererheapen steg vid start och varierade sedan inom intervallen ovan. En del heap fanns kvar efter avslut och efter paketbytet. Provet mäter rendererprocessens JavaScript-heap efter GC och kontrollerar workerns livscykel. [Editor](acceptance/studio-soak-editor.json) · [Player](acceptance/studio-soak-player.json)

### 30 minuter på den kompilerade alpha-kandidaten

Editorn och Player körde referensprojektet med 50 noder, 75 kopplingar och 25 sprites i separata processer i Chrome 158.0.8127.109 på en Apple M5 Pro med 24 GiB. Byggrevisionen var `8060fc36dc16a47e3fecffe707db94b6ccc6a0fc` och testverktyget var `74b8496e`. Båda ytorna spelade 1 800,01 simulerade sekunder under drygt 1 800 sekunder väggtid. Alla 31 provpunkter per yta visade samma körningsworker och alla 25 sprites. Antalet körningsworkers gick till noll efter **Stop run** i editorn och efter paketbyte i Player. Inga sidfel registrerades. [Editor](acceptance/studio-soak-editor-8060fc3.json) · [Player](acceptance/studio-soak-player-8060fc3.json)

| Yta | Heap minut 5–30 efter GC, MB | DOM-noder minut 5–30 | Händelselyssnare minut 5–30 | Heap efter avslut eller paketbyte, MB |
| --- | ---: | ---: | ---: | ---: |
| Editor | 23,60–25,56 | 7 592–7 593 | 2 571–2 661 | 22,54 |
| Player | 8,67–9,90 | 722 | 345–352 | 7,01 |

Rendererheapens median under minut 5–11 respektive 25–30 var 25,09 och 24,23 MB för editorn samt 9,82 och 9,88 MB för Player. DOM-noderna och lyssnarna höll sig inom de uppmätta intervallen efter uppvärmningen. Helheten behöver också provas på den utsedda svagare fysiska enheten. [Prestandakravet](https://linear.app/caripson/issue/CAR-356)

## Player på liten och stor skärm

| Webbläsare | Verifiering |
| --- | --- |
| Chrome 158.0.8127.109 | Sex vyer, tangentbord, touch, reducerad rörelse, Axe och fristående offlinepaket |
| Edge 158.0.4370.61 | Sex vyer, tangentbord, touch, reducerad rörelse, Axe och fristående offlinepaket |
| Playwright WebKit 26.6 | Sex vyer, tangentbord, touch, reducerad rörelse, Axe och fristående offlinepaket |
| Playwright Firefox 155.0 | Sex vyer, tangentbord, touch, reducerad rörelse, Axe och fristående offlinepaket |
| Installerad Safari 27.2 | Sex viewportstorlekar, tangentbord vid 390×844 och öppning från lokal ZIP |

Matrisen körde det granskade köpaketet från det kompilerade bygget `4375673` vid 360×800, 390×844, 768×1024, 844×390 i liggande läge, 1280×800 och 1920×1080. Chrome, Edge, WebKit och Firefox verifierade synligt tangentbordsfokus, Play/Pause/Reset, kövärdet som text och aktivering med emulerad touch i liggande läge. Axe rapporterade noll WCAG A/AA-träffar vid 390 px i mörkt tema och 1280 px i ljust tema i alla fyra webbläsare. Samma paket importerades från disk i varje webbläsare. Player spelade upp och nollställde kön utan HTTP-anrop efter filvalet. IndexedDB förblev tomt. [Player-matris och filhashar](acceptance/studio-player-browser-matrix-4375673.json) · [Tidigare mätserie](acceptance/studio-player-browser-matrix-e893e60.json)

Installerad Safari 27.2 på macOS 27.2.1 körde samma granskade ZIP i ett privat fönster på en Apple M5 Pro med 24 GiB minne. En lokal testvärd serverade de oförändrade paketfilerna i ramar med samma sex viewportstorlekar. I varje vy visade Player 23 objekt i kön, växlade till **Rush**, hann spela minst 0,200 sekunder, höll klockan still under Pause och återgick till 0,000 s vid Reset. De fyra transportytorna var minst 44 × 44 CSS-pixlar. Vid 390×844 följde ett separat verkligt tangentbordsprov fokus från filväljaren till Play, Pause och Reset med **Option + Tab**. Enter startade och pausade. Mellanslag återställde. Provet registrerade en 2 px fokusmarkering på alla tre reglagen. [Safari-resultat](acceptance/studio-player-native-safari-4375673.json)

Samma privata Safari-fönster öppnade ZIP-filen lokalt med Player-runtimen från en värd som saknade paketets innehållsfiler. Player visade samma innehållshash, spelade, stannade vid 7,438 s och återställde till Ready vid 0,000 s. Testservern registrerade inga fler lokala anrop efter den inledande saknade manifestfilen. Safari-provet använde datorns vanliga rörelseinställning. Den automatiska matrisen körde med reducerad rörelse. Prov på verklig mobil och utsedd svagare fysisk värd återstår. [ZIP-prov och värdlogg](acceptance/studio-player-native-safari-4375673.json)

Samma viewport- och offlineprov passerade efter att Player fick stöd för sparade Stage-ramar utan sprites och efter korrigeringen av fokus vid ett Behavior-fel. Varje matris använde ett granskat paket exporterat från den kompilerade revisionen och verifierade paketets filhashar mot det bygget. Ett separat prov verifierade den tomma Stage-ramen i det nedladdade paketet. [Stage-ram](acceptance/studio-player-browser-matrix-d3aa228.json) · [Fokus vid Behavior-fel](acceptance/studio-player-browser-matrix-a9cf6d0.json) · [Stage-proven](../frontend/tests/studio-e2e/standalone-player.spec.ts)

Den återanvändbara matrisen kördes även med det nya köpaketet från `6d269a7`. ZIP-filens SHA-256 matchade den granskade publikförhandsvisningen. Samtliga 24 kombinationer av webbläsare och vy passerade. De åtta Axe-kontrollerna gav noll WCAG A/AA-träffar. De fyra separata ZIP-importerna spelade upp och återställde kön utan HTTP eller IndexedDB. [Mätserie från `6d269a7`](acceptance/studio-player-browser-matrix-6d269a7.json)

Matrisen från `efa78bd` verifierade även att Player har en tillgänglig Score-status när uppspelning börjar och ett kövärde som kan läsas vid behov. Det separata offlineprovet verifierade att väntemeddelandet ändras när en signal släpper fram Score, med tangentbordsfokus kvar på spriten. [Matris från `efa78bd`](acceptance/studio-player-browser-matrix-efa78bd.json) · [Offlineprov](../frontend/tests/studio-e2e/standalone-player.spec.ts)

Ett tidigare Firefox-prov kördes med Playwright 1.63.0 på Apple M5 Pro, 24 GiB minne och macOS 27.0.1. En tillfällig, isolerad katalog för webbläsarens appdata lät Firefox starta sin testprofil. Den testade Player-runtimens ID `a70f59494d951794eda93574965a52ac7f24515bccc1a3a48ca149aaa2e5eb9c` matchade produktionsbygget från `54d33db`. Sju browserfall passerade, däribland kö, nedräkning, nätverksredundans och fysik i fristående offlinepaket.

I ett tidigare prov öppnade installerad Safari redundanspaketet med Player-runtime från `54d33db` på en lokal testadress. Öppningsvyn vid 390×844 visade **Ready**, den erbjudna belastningen på 3 600 objekt per timme och status för båda rutterna. Safari rapporterade sidan som `hidden` under den körningen.
