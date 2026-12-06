# Studio före release

Här samlas vad som har verifierats och vad som behöver provas på den revision som ska publiceras. Den här checklistan följer [CAR-363](https://linear.app/caripson/issue/CAR-363). Beslutet om att gå vidare från utvecklingsdemon finns i [CAR-320](https://linear.app/caripson/issue/CAR-320).

## Verifierade miljöer den 5 december 2026

De publika manifesten nedan rapporterade rena källbyggen med bryggversion `0.11.1`. GitHub Actions visar samma fullständiga revision i respektive publiceringskörning.

| Miljö | Publicerad revision | Studio och Behaviors |
| --- | --- | --- |
| [Staging](https://visualnerve.caripson.com/downloads/bridge-release.json) | `874ee6b604d0357f1ef54bf2b23ca8a6960ed41a` · [CI](https://github.com/Caripson/visualnerve/actions/runs/47345894604) · [Deploy S3](https://github.com/Caripson/visualnerve/actions/runs/47512348348) | Behavior-förhandsvisning via `VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW=1` och `?behaviors=1`. Studio-redigeraren är tillgänglig i en separat lokal utvecklingskörning vid den revisionen. |
| [Publik webbplats](https://www.visualnerve.com/downloads/bridge-release.json) | `b1b1c21b64e357222ff97caea360b6483d92f343` · [Deploy production](https://github.com/Caripson/visualnerve/actions/runs/46913878335) | Startsidan länkar till appens separata domän. |
| [Krypterad produktionsapp](https://app.visualnerve.com/downloads/bridge-release.json) | `b1b1c21b64e357222ff97caea360b6483d92f343` · [Deploy isolated app](https://github.com/Caripson/visualnerve/actions/runs/46913877800) | `VITE_VISUAL_NERVE_BEHAVIORS=1`. Studio-förhandsvisningen är avstängd. |

Revisionskontrollen i manifestet gäller det publicerade källpaketet. Kontrollera även att webbläsaren laddar den byggda editorn och att funktionerna stämmer med flaggorna, särskilt efter en service worker-uppdatering. [Historisk stagingkontroll](STUDIO_DEV_BASELINE.md#5-december-2026-staging-verification) · [Kontrollerad appuppdatering](DEPLOYMENT.md#controlled-app-update-protocol)

`54f4822cf7ce2020f9320a556b5a86b23c16bad3` förberedde den manuella stagingbyggnaden med `VITE_VISUAL_NERVE_STUDIO_PREVIEW=1`. Den byggda appen provades lokalt under stagingens URL. Länken från startsidan öppnade ett separat krypterat valv. **Bouncing ball** gav golvkontakt, Reset nollställde räknaren och den lokala Go-bryggan gav samma sparade projekt via REST och MCP. Det ordinarie stagingdiagrammet låg kvar i sin arbetsyta. Studio använder runtimeversion `1` och `planck@1.4.2` med ett fast steg på `50` tick. [Stagingtest](../frontend/tests/e2e/app-routing.spec.ts) · [Runtime och fysik](STUDIO_DEV_CONTRACT.md)

## Alpha på den integrerade kandidaten

Kör recepten från två nya webbläsarprofiler, en för redigeraren och en för mottagaren. Spara SHA, byggflaggor, webbläsarversioner och länkar till testresultaten tillsammans med det granskade Player-paketets manifest och SHA-256.

Kör den lokala alpha-sviten från `frontend` efter ett stagingbygge med Studio aktiverat. Den kräver byggets exakta Git-revision och serverar de byggda filerna lokalt under stagingadressen. Redigeraren och Player öppnas i egna testprofiler. Redundansflödet använder den lokala Go-bryggan via TLS.

```sh
VN_STUDIO_ALPHA_BUILD=../public VN_STUDIO_ALPHA_REVISION="$(git rev-parse HEAD)" \
  npx playwright test -c playwright.studio.config.ts --browser chromium
```

| Prov | Resultat att jämföra | Reproducerbart underlag |
| --- | --- | --- |
| Första formen | Blank Studio öppnar Stage, Cast och Score. Ett drag skapar Cast-medlemmen, spriten och dess spann på samma bildruta. Formen syns även när en ledig Score-kanal är dold eller en solokanal är upptagen. Ett uttryckligt stängt fönster förblir stängt vid nästa form. | [Malltest](../frontend/tests/studio-e2e/templates.spec.ts) |
| Knappar och ljud | Rita en knapp före markören eller scriptet. Förhandsvisa den, lägg till och ta bort dess mål och prova en granskad aktivering. Dra ljud från Cast till en exakt bildruta i Score. | [Knapp och Player](../frontend/tests/studio-e2e/stage-content.spec.ts) · [Ljud i Score](../frontend/tests/studio-e2e/media-score.spec.ts) |
| Stage-export utan Score | Export från redigeraren, REST och MCP ger samma SVG och transparenta PNG för samma sparade Stage. Bryggan verifierar version och läsbehörighet. | [Bryggtest](../frontend/tests/studio-e2e/bridge.spec.ts) |
| Återställning mellan flikar | Återställ en krypterad backup med samma diagram-ID. Den gamla Stage-körningen avslutas, en gammal Cast-katalog kan inte importeras och Player kräver en ny granskning före nästa öppning. | [Stage](../frontend/tests/studio-e2e/workspace-replacement.spec.ts) · [Cast](../frontend/tests/studio-e2e/cast-collections.spec.ts) · [Player](../frontend/tests/studio-e2e/player-publication.spec.ts) |
| Återanvändning och redigering | En omskalad och borttagen cirkel kan placeras igen från Cast med sina originalmått. Dolda effektspår sparas som arbetsyteval och en dold väntpunkt stoppar fortfarande Score. | [Spriteprov](../frontend/tests/studio-e2e/stage-sprite-sizing.spec.ts) · [Effektspår](../frontend/tests/studio-e2e/score-timeline.spec.ts) |
| Rörelse och flerval | Stage följer den aktiva rörelsebanan när spelhuvudet flyttas. Ändra en punkt med Skift-drag, se samma nyckel i Score och ångra ändringen. Inspector kan spara opacitet och geometrilås för flera sprites i en ändring. | [Rörelsebana](../frontend/tests/studio-e2e/stage-motion-path.spec.ts) · [Flerval](../frontend/tests/studio-e2e/sprite-group-inspector.spec.ts) |
| Helskärm och paus | Första Escape stänger den öppna dialogen. En bekräftad paus består när ett tidigare klick på Stage kvitteras. Explicit Play behandlar den köade aktiveringen en gång. Play på ett avslutat körnings-ID svarar 409 och bevarar tillståndet. | [Helskärm](../frontend/tests/studio-e2e/dock.spec.ts) · [Paus](../frontend/tests/studio-e2e/bridge-lifecycle.spec.ts) · [Körningskontroller](../frontend/tests/studio-e2e/bridge.spec.ts) |
| Whiteboard och kö | Samma flöde syns i Charts och i förklaringen. Kön fortsätter under Hold Score, global Pause fryser båda klockorna, och Reset återställer startscenariot. | [Körecept](STUDIO_DEV_DEMOS.md#1-från-skiss-till-normaldag-och-rusning) · [Exempeltest](../frontend/tests/studio-e2e/templates.spec.ts) |
| Nedräkning | Scrub visar rätt bildruta, Play följer Score-klockan och Exit fullscreen återställer fokus. | [Nedräkningsrecept](STUDIO_DEV_DEMOS.md#2-nedräkning-i-stage-helskärm) · [Scoretest](../frontend/tests/studio-e2e/score-timeline.spec.ts) |
| Fysisk boll | Godkänd kontaktkälla räknar första golvkontakten. Reset återställer kropp, räknare och väntvillkor. | [Fysikrecept](STUDIO_DEV_DEMOS.md#4-rita-och-studsa-en-boll) · [Fysiktest](../frontend/tests/studio-e2e/physics-controls.spec.ts) |
| MCP och redundans | Skapa projektet via MCP, ändra ett reglage i Studio och följ primär väg, reservväg, avbrott och återhämtning. Samma seed och indata ger samma körresultat i Studio, REST, MCP och Player. | [Exakta anrop](STUDIO_DEV_MCP.md) · [Bryggtest](../frontend/tests/studio-e2e/bridge.spec.ts) |
| Player och delning | Granskningen, förhandsvisningen och nedladdningen ger samma ZIP. En ny profil kan spela filen offline och granska sina egna Behavior-källor. Prova att ersätta och ta bort samma paket på godkänd testvärd enligt guiden. | [Paket och manuell publicering](STUDIO_PLAYER_PACKAGE.md) · [Player-test](../frontend/tests/studio-e2e/standalone-player.spec.ts) |

Knyt resultatet till [replay och samtidighet](https://linear.app/caripson/issue/CAR-354), [lagring och migration](https://linear.app/caripson/issue/CAR-355) och [prestanda och tillgänglighet](https://linear.app/caripson/issue/CAR-356). [Prestandaproven](STUDIO_PERFORMANCE.md) beskriver körningar, miljöer och gränsen mellan emulering och fysiska enheter.

Det lokala stagingbygget `41d8818a99d0be76e19a90ecdc1c32c5b62d5ff5` passerade nio alpha-flöden i Chromium, inklusive den första ritgesten med mus och touch, återanvändning av en ritad form och dolda effektspår. Manifestet bekräftade exakt revision och rent källunderlag. Bygget använde Node 22.23.5, Hugo 0.148.2 och Go 1.26.0 med både Studio- och Behavior-förhandsvisning aktiverade. Startsidan öppnade det separata krypterade Studio-valvet och den ordinarie arbetsytan gick fortfarande att nå. Chromium och WebKit passerade övningen med den arkiverade krypterade klienten. Samma granskade Player-ZIP verifierades i Chrome, Edge, WebKit och Firefox med 24 kombinationer av webbläsare och visningsstorlek samt offlineuppspelning i alla fyra. [Återgång](acceptance/studio-release-rollback.md) · [Player-resultat](acceptance/studio-player-browser-matrix-41d8818.json)

Revision `6229bc78ae4c294473b2c7cc5a72ec4150e55611` passerade 15 alpha-flöden i Chromium från samma lokala byggkedja och ett rent källunderlag. De sex nya fallen täckte rörelsebanans aktiva spann, direktredigering och Undo samt opacitet och geometrilås för flerval med mus, tangentbord och touch. Återgång passerade i Chromium och WebKit. Den granskade Player-filen passerade 24 visningsstorleksprov samt fyra offlineprov i Chrome, Edge, Playwright WebKit och Firefox. [Återgång](acceptance/studio-release-rollback.md) · [Player-resultat](acceptance/studio-player-browser-matrix-6229bc7.json)

Revision `59daafa4b4ad34ce81bab8a34fe6fc1fffc148d5` passerade 18 alpha-flöden i Chromium med rent källunderlag och den lokala stagingbyggkedjan. En Score-dialog stängdes före helskärmen, sen kvittens kunde inte häva en bekräftad paus och Play mot en avslutad körning bevarade ögonblicksbilden och tidigare replay. Bryggproven använde de kompilerade filerna och den lokala Go-bryggan via TLS. Återgång passerade i Chromium och WebKit. Player gick igenom 24 visningsstorleksprov och fyra offlineprov för samma granskade ZIP. [Återgång](acceptance/studio-release-rollback.md) · [Player-resultat](acceptance/studio-player-browser-matrix-59daafa.json)

Revision `8d219cd213804e646bfbaddf7e1e74fb7ad9d87a` passerade 22 alpha-flöden i Chromium från ett rent lokalt stagingbygge. De nya proven täckte synlig placering när en kanal är dold eller solo, tidig placering av knappar, ljuddrag till Score och Stage-export för projekt utan Score. Exportprovet använde den lokala Go-bryggan via TLS. De enskilda flödena passerade även i WebKit under utveckling. Go-sviten och 5 657 frontendenhetstester passerade. Återgång passerade i Chromium och WebKit. Ett granskat Player-paket passerade 24 visningsstorleksprov och fyra offlineprov. [Återgång](acceptance/studio-release-rollback.md) · [Player-resultat](acceptance/studio-player-browser-matrix-8d219cd.json)

Revision `4e7b4a923ef0423444e58a6b4983bf46ee1d376e` passerade 26 alpha-flöden i Chromium från ett rent lokalt stagingbygge med Go-bryggan via TLS. Samma byggfiler passerade nio tvåfliksprov för Cast, Stage och Player i installerad Chrome 158.0.8127.108, installerad Edge 158.0.4370.61 och Playwright WebKit 26.6. Go-sviten och 5 670 frontendtester passerade, inklusive avbruten verifiering, en gammal bryggbehörighet, återställda körningsarkiv och deras kontrollpunkter. Återgång passerade i Chromium och WebKit. Player-runtimens ID är oförändrat från den tidigare matrisen. [Återgång](acceptance/studio-release-rollback.md) · [Player-resultat från föregående bygge](acceptance/studio-player-browser-matrix-8d219cd.json)

## Beta med nya användare

Låt minst fem personer som inte byggt funktionerna göra uppgiften från startsidan utan en genomgång först. Be varje person skapa ett eget diagram från ett Studio-exempel, byta namn på en nod, använda en guidad förklaring, få trafiken att välja reservvägen, återställa körningen och låta en andra profil öppna det exporterade paketet. Deltagaren kan använda Help, mallguiden och appens instruktioner.

Anteckna revision, enhet, webbläsare, genomförda steg och var vägledning behövdes. Fråga vad som fick trafiken att byta väg och hur personen gick tillbaka till startläget. Målet är att minst fyra av fem kan förklara sambandet och återställa utan vägledning. Använd resultatet för att justera produkten och hjälpen. Automatiska webbläsarprov används som separat teknisk evidens. Betaresultat från de fem deltagarna återstår.

## Publicering och återgång

1. Följ [den manuella distributionsordningen](DEPLOYMENT.md) från grön CI på exakt SHA till manuell **Deploy S3** och staginggranskning. Öppna [Studio preview](https://visualnerve.caripson.com/app/?studio=1) efter att den granskade byggnaden är publicerad.
2. På samma revision, följ vägen från startsidan till mallar, [Studio-hjälp](../hugo/content/help/studio-templates.md), [språkreferens](../hugo/content/help/visual-nerve-script.md) och [API/MCP](MCP.md). Kontrollera vilket projektvalv som faktiskt öppnas och att den vanliga stagingarbetsytan fortfarande går att öppna.
3. Dokumentera den verifierade stagingkörningen, kandidatens kontrollresultat, beta och [rollbackövningen](acceptance/studio-release-rollback.md) före ägarens beslut. Följ därefter befintlig exakt-SHA-ordning för [webbplatsen](DEPLOYMENT.md#production-approval-is-currently-an-explicit-sha-gate) och [den isolerade appen](APP_ORIGIN_DEPLOYMENT.md). Förhandsvisningen är avstängd i dagens produktionsbygge.
4. Efter publicering jämför det senaste lyckade arbetsflödet, manifestet och appen som laddas från den publika adressen i en ren profil. Prova hjälplänkar, redigeraren, ett nedladdat Player-paket och den lokala bryggan med uttrycklig behörighet om den ingår i releasen.

En äldre byggnad kan tillfälligt göra Studio-valvet otillgängligt i gränssnittet. Behåll valvet i samma webbläsarprofil och ha projektfil och Player-paket från den granskade revisionen till hands. Prova återgång och återöppning med samma origin i en engångsprofil. Det manuella publiceringsflödet och dess revisionskontroller gäller även en korrigerande release. Ett tidigare publicerat paket har sin egen version och öppnas separat i Player.
