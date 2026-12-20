# Demoflöden för Visual Nerve Studio

Starta Studio från en lokal checkout. Skapa ett tillfälligt krypterat workspace om Studio visar startguiden. Spara återställningsnyckeln och godkänn lokal lagring. Studioläget använder ett eget lokalt workspace.

```sh
cd frontend
npm ci
VITE_VISUAL_NERVE_STUDIO_DEV=1 npm run dev -- --port 5183 --strictPort
```

Öppna Studio och välj **New diagram → Template collection → Studio examples**. Välj ett exempel och skapa en namngiven, redigerbar kopia. **Template guide** öppnar samma instruktioner i projektet. Exempelfilerna längre ned kan också öppnas via **Import**. Exemplen använder syntetiska data. [Studio lokalt](http://127.0.0.1:5183/?studio=1)

Med Hugo 0.140 eller nyare tillgängligt i terminalen öppnar **Guide** den lokalt byggda hjälpen direkt från Studio. Sök på `Physics for drawn objects`, eller öppna [Studio-recepten](http://127.0.0.1:5183/help/studio-recipes/).

För stora provprojekt, Player-matrisen och mätningar av Score och fysik, se [prestanda och tillgänglighet i Studio](STUDIO_PERFORMANCE.md).

## Börja med en Studio-mall

| Mall | Prova | Förväntat resultat |
| --- | --- | --- |
| **Whiteboard walkthrough** | Redigera **Intake → Review** i Charts och jämför med **Checkout sketch** i Stage. Öppna **Window → Score** när du vill lägga till en presentation. | Skissen och de två redigerbara noderna går att använda direkt för att bygga ett vanligt diagram. |
| **Checkout queue** | Välj **Normal day** eller **Rush hour** under **Score scenario** och välj **Play**. En arbetsplats behandlar ett ärende åt gången på 0,2 sekunder med fast seed 42. | Om sex respektive 24 ärenden kommer samtidigt väntar fem respektive 23 vid start. I Rusning flyttas presentationen till **Rush hour** när kön går över tröskeln. Prova **Hold Score** och följ kön i Charts. **Reset** upprepar samma scenario. Välj **Stop run** före scenariobyte. |
| **Countdown** | Välj **Play** i Score. Flytta sedan spelhuvudet och redigera en nyckelbild på **Countdown card**. | Stage visar **3**, **2**, **1** och **Go!** i en 30 fps-scen. **Reset** går tillbaka till början av Score. |
| **Signal yard** | Förhandsvisa bildruta 114. Välj **Signal arm** i Cast och öppna **Edit registration point**. Återställ till mitten och ångra. Ändra sedan bara **East signal** via **Sprite appearance → Pivot**. | Båda armarna vrids runt mässingsfästet vid X 20 och Y 20 i originalbilden. Med en egen pivot ändras bara den valda placeringen. |
| **Orbit lights** | Välj **Preview Stage → Play** eller jämför bildruta 0, 60 och 120 i Score. Markera **Cobalt** och växla **Inspector → Sprite appearance → Ink** mellan **Add Pin** och **Add**. | De tre ljusen i Cast delar en vit bild. De ger ett ljust centrum när de möts. Vid bildruta 60 är mitten mörk. Med Add slår en kanal om när summan passerar 255. |
| **Light trails** | Välj **Preview Stage → Play**. Dra den gröna pennan över rutnätet och det rosa suddgummit över en del av spåret. | Två ljus ritar en rosett. Vid bildruta 360 väntar Score och du kan fortsätta rita. Pausa och jämför med **Verify replay**. |
| **Matte lab** | Markera **Probe** på Stage och tillåt **Check fit**. Välj **Preview Stage → Play**. Flytta skivan åt höger med mus eller piltangenter. Pausa och öppna **Window → Behavior diagnostics**. | Skivan är blå i urtaget, orange vid kanten och grön när den ligger helt på plattan. Öppna **Sprite hits** på ett `spriteMessage` i Trace. Välj **Use event in trial**, ändra **Within** och välj **Run isolated trial**. Det ändrar bara provresultatet. |
| **Map explorer** | Välj **Mini marker** i Stage och tillåt **Navigate** i Inspector. Gör samma sak med **Follow marker** på **Large marker**. Välj **Preview Stage → Play**. Dra den röda punkten på den lilla kartan eller ge den fokus och använd piltangenterna. | Båda kartorna visar samma hamn. Den stora markören är dubbelt så stor och rör sig dubbelt så långt. Röda streck vid kartans kanter följer markörens mitt. Kontrollera med **Pause → Verify replay** och exportera som SVG eller PNG. |
| **Parcel sorting** | Välj **Rail parcel** i Stage och granska **Confirm delivery** i Inspector. Tillåt skriptet och välj **Preview Stage → Play**. Dra båda paketen till den gröna ytan. | Övre paketet går att flytta fritt utan skript. Det undre följer skenan och får en bock när det släpps vid målet. Välj **Reset** för att börja om. |
| **Score handoff** | Välj **Window → Code → Movie** och välj **Hold the sun** under **Saved Behavior**. Granska och tillåt skriptet. Välj **Preview Stage → Play**. Klicka på solen vid **HOLD** och igen vid **RELEASE**. | Solen står stilla när den gröna markören passerar luckan i kanal 1. Vid det andra klicket hoppar solen till den aktuella positionen i nästa spann och följer animationen igen. Klicka vid **AGAIN** för att börja om. |
| **Pinwheels** | Välj **Window → Code → Movie**, välj **Breeze** under **Saved Behavior** och granska och tillåt skriptet. Välj **Preview Stage → Play**. Klicka på vänstra hjulet. Välj **Remove right** och sedan **Add right wheel**. | `on startMovie` placerar 17 sprites från 11 Cast-original. Vänstra hjulet står stilla när det högra återkommer. Pausa, öppna **Score → Script channels** och jämför kanalerna 11 och 21. **Reset** tömmer skriptets kanaler. |
| **Launch clock** | Välj **Window → Layout sets → Movie scripting → Apply layout**. Granska och tillåt **Flight control**. Välj **Preview Stage → Play**. Vänta åtta sekunder eller välj **Launch now**. Välj **Restart** medan raketen stiger. | Klockan visar återstående tid på **Ignition**. Vid start byter **Display** från **countdown** var 100:e ms till **climb** var 40:e ms. Följ bytet i **Window → Behavior diagnostics → Timers**. **Pause → Verify replay** ska återge samma läge i Studio och i exporterad Player. |
| **Constellation** | Välj **Window → Layout sets → Movie scripting → Apply layout**. Granska och tillåt **Starlight**. Välj **Preview Stage → Play**. Klicka på sex platser på himlen. Prova ett sjunde klick och börja sedan om med **R** eller **Restart**. | I `on startMovie` placeras tre sprites från Cast. **plot** ritar en stjärna vid tryck och **light** tänder den vid uppsläpp. Efter sex stjärnor kopplas båda bort. Omstart tömmer inmatningskön och kopplar in dem igen. Kontrollera **Pause → Verify replay** i Studio och Player. |
| **Scripted sunrise** | Välj **Window → Code → Movie** och välj **First light** under **Saved Behavior**. Granska och tillåt skriptet. Välj **Preview Stage** och **Play**. Dra solen åt vänster. | `on startMovie` ritar hela landskapet på en tom Stage. Speglingen i vattnet följer solen. Pausa och exportera den aktuella bilden som SVG eller PNG. **Reset** tömmer ritlagret. |
| **Proof sheet** | Tillåt **Proof controls** på **Draft** och starta uppspelningen. Ändra titeln till vänster och klicka på **Proof** till höger. Tryck Enter och klicka på **Proof** igen. Tryck Skift+Enter. | Enter låser en placering. Skift+Enter låser båda. Klicka på en låst titel för att fortsätta skriva där du var. **Reset** återställer originalen och låser bara **Proof**. |
| **Color keys** | Öppna **Play keys** i **Cast → Behaviors**, granska koden och tillåt den. Välj **Preview Stage → Play**. Klicka på en färgprick eller tabba till Stage och tryck 1–4. | `on startMovie` ritar klaviaturen. A4, C♯5, E5 och A5 spelas från Cast i MP3, Ogg Vorbis, Ogg Opus och FLAC. Markören följer tonen. I ett exporterat Player-paket väljer du **Behavior sources → Play keys · v4**, granskar koden och väljer **Allow Play keys → Play**. Vänta på **Ready to play** och prova prickarna igen. |
| **Night mix** | Granska **Tape start** och **Mix** i **Cast → Behaviors**. Välj **Preview Stage → Play**, sedan **Bass**, **Bells**, **Both** och direkt **Swap**. De två ljuden byter sida när övertoningen är klar. Prova **Fade out** och **Fade in** medan bandhjulen fortsätter snurra. |
| **Korta en ljudslinga i Night mix** | Stoppa filmen. Ersätt raden för **Bells** i **Tape start** med `play sound 2 member "Bells" from 2000 ms to 4000 ms`. Behåll båda looparna. Spara, granska och tillåt skriptet. Spela upp igen. | Klockspelet upprepas fyra gånger under basens åtta sekunder. Båda originalen i Cast finns kvar i full längd. Prova också att [köa två delar av samma inspelning](../hugo/content/help/visual-nerve-script.md#play-part-of-a-recording) till en video. |
| **Coast postcards** | Välj **Window → Code → Cast → Visit headland**, granska **Turn card** och tillåt källan. Starta **Preview Stage → Play**. Tryck på knappen och släpp utanför. Klicka sedan på **Visit headland** och gå tillbaka med **Visit harbour**. Båda använder samma skript med olika markörer. Prova även Enter och mellanslag. |
| **Print desk** | Välj **HTML proof** och tillåt **Print controls** i Inspector. Öppna **Window → Code → Movie** och tillåt **Masthead**. Välj **Preview Stage → Play**. Klicka på vänstra korrekturet. Byt *quiet* mot *busy* i **Draft** och klicka på högra korrekturet. | Vänster rubrik har kvar *quiet*. Båda behåller kursiv stil och länken på *harbour*. Prova **Pause → Verify replay**. Stoppa filmen och välj **Text file…** när du redigerar Draft i Cast. Exportera och läs tillbaka HTML och RTF. [Se skriptet](../hugo/content/help/visual-nerve-script.md#copy-a-formatted-headline). |
| **Headline editor** | Granska och tillåt **Swap word** på **Headline**. Starta uppspelningen. Tryck Enter två gånger och skriv sedan ett nytt ord. | Det markerade ordet växlar mellan *quiet* och *bright*. Stilen följer med vid bytet och *morning* förblir grönt. Pausa och välj **Verify replay**. |
| **Parcel label** | Granska och tillåt **Digits only** på **Postal code**. Välj **Preview Stage** och **Play**. Skriv `12A3` i första fältet, tryck Tab eller Enter och skriv Lund i det andra. | Postnumret blir 123. Skift+Tab går tillbaka. Markera en siffra och ersätt den. Pausa och välj **Verify replay**. **Reset** tömmer båda fälten. |
| **Markera med ett klick** | I **Parcel label**, lägg till och tillåt filmskriptet från *Select text under the pointer*. Skriv Röd&#124;Blå himmel&#124;Grön i **City**. Klicka på en bokstav i *Blå*. Båda orden *Blå himmel* ska markeras. Byt till `select mouseWord` och prova igen. Nu markeras bara *Blå*. |
| **Bläddra i en text** | Lägg en lång text i en låg textruta och aktivera **Editable during playback**. Lägg skriptet från [Scroll a text field](../hugo/content/help/visual-nerve-script.md#scroll-a-text-field) på spriten. Klicka i texten och prova J och K för en rad, F och B för en sida, P för 24 pixlar och 0 för början. Markera ett ord och bläddra. | Markeringen finns kvar när du bläddrar tillbaka. En rad följer textens radbrytning även när du gör rutan smalare. Pausa och välj **Verify replay**. |
| **Vrid de yttre rutorna** | Börja med **Blank Studio**. Välj **Cast → New movie script** och lägg till [Turn the outer tiles](../hugo/content/help/visual-nerve-script.md#turn-the-outer-tiles). Koppla skriptet till filmen, tillåt det och välj **Preview Stage → Play**. Skift-klicka på den högra rutan. Klicka sedan på varje ruta utan Skift. | `on startMovie` ritar en bild och placerar den på tre kanaler. Skift-klick lämnar alla tre orörda. Vanliga klick vrider de två yttre rutorna 45 grader. Mittenrutan står kvar. Välj **Pause → Verify replay** och prova samma sak i exporterad Player. |
| **Läs en textlänk** | Markera text i Cast. Fyll i **Link name** och prova [Find a link at a fixed point](../hugo/content/help/visual-nerve-script.md#find-a-link-at-a-fixed-point). Välj **Use event in trial → Text fields at handler entry**, fäll ut fältet och öppna **Probe text**. | Kontrollera länknamnet vid (120, 60) på Stage. Växla till **Local** och jämför med (80, 20). Prova även marginalen. Där kan du hitta närmaste tecken utan att träffa en länk. |
| **Mät radbrytning** | Placera samma text från Cast i två rutor med olika bredd. Lägg skriptet från [Measure wrapped text](../hugo/content/help/visual-nerve-script.md#measure-wrapped-text) på båda. Rulla nedåt, klicka i en ruta och tryck U. Välj **Use event in trial** i **Behavior diagnostics** och jämför **Visual lines**. | Den översta raden hamnar längst ned när du bläddrar uppåt, om det finns tillräckligt med text före den. En smalare ruta kan behöva fler rader. Ändra radhöjderna i provet och kontrollera att filmen är oförändrad. |
| **Parcel label med filmskript** | Lägg till filmskriptet från *Control cut, copy and paste* i språkhjälpen. Granska och tillåt skriptet. Spela upp och tryck **Skift+Enter** i City. Prova att klippa ut, kopiera och klistra in via kortkommandon och snabbmenyn i båda fälten. Skriv in ett värde. | **Behavior diagnostics → Trace** visar att kommandona är avstängda. Du kan fortfarande markera och skriva. Tryck **Skift+Enter** igen för att använda urklippet i båda fälten. Prova även **Pause → Verify replay** och exporterad Player. |
| **Daylight slider** | Granska och tillåt skripten på **Handle** och **Sun**. Välj **Preview Stage** och **Play**. Dra reglaget förbi båda ändarna. Med fokus på handtaget flyttar vänster och höger fem procentenheter. Håll Shift för att flytta en i taget. Enter tar ett kvarts steg. | Solen blir orange nära horisonten. Mittpunkten stannar vid spårets ändar. Pausa och välj **Verify replay**. |
| **Network redundancy** | Välj **Explore → Play**. Standardlasten är ett ärende per sekund. Stäng **Primary route** och stäng sedan **Reserve route**. | Nya ärenden använder reservvägen när den är öppen. **Failed deliveries** ökar när båda vägarna är stängda. **Reset** öppnar båda igen. |
| **Bouncing ball** | Granska **Floor contact** på **Ball** i Inspector och välj **Allow saved source**. Välj **Play**. Bollen har 1 kg massa och studskoefficient 0,75. | Första golvkontakten ändrar bollens färg, ökar **Hits** och släpper Score-väntan. **Reset** återställer bollen och räknaren. Välj **Stop run** för att rita en ny cirkel eller ändra fysikvärden. |
| **Mass and impulse** | Välj **Light ball** på Stage, granska **Same impulse** i Inspector och välj **Allow saved source**. Välj **Play** så får båda bollarna en impuls på 4 N·s. | **Physics values** visar 4,00 m/s för den lätta bollen och 1,00 m/s för den tunga. **Reset** återställer båda till vila. |

Följ guiden från bildimport och nodkoppling till en markör, en nyckelbild, en aktiverings-Behavior och en fristående Player. [Från skiss till delbar Studio-förklaring](../hugo/content/help/studio-templates.md#from-a-sketch-to-an-interactive-explanation) · [Skapa samma mall via REST eller MCP](STUDIO_DEV_MCP.md#create-a-studio-template-copy)

Använd **Charts** för diagram och processmodell. **Stage** visar sprites, inklusive skisser och Score-presentationer, i en egen vy. Öppna de paneler du behöver via **Window** i översta menyraden, till exempel **Cast**, **Inspector**, **Score** och den separata **Code**-panelen. På smala skärmar växlar knapparna **Charts** och **Stage** mellan arbetsytorna.

Tryck **Alt + W** (**Option + W** på Mac) från en rityta eller panelrubrik för att öppna **Window**. Använd **Tab** mellan menyvalen och **Enter** eller **mellanslag** för att öppna ett avsnitt. **Escape** stänger menyn och återför fokus till kontrollen du kom från om den fortfarande är synlig.

I diagrammets rubrikrad öppnar ikonen med två personer **Collaboration** och nedladdningsikonen öppnar **Export**.

I diagramverktygsraden kör ikonen med sammankopplade rutor bredvid riktningsväljaren **Auto layout**. I Charts öppnar hierarkiikonen **Understand**, ikonen med tre fält **Examples** och databasikonen **Explore data**. I tankekartor lägger grenikonen bredvid **Add subtopic** till ett syskonämne. När en nod är markerad öppnar listikonen statusväljaren. Bocken markerar noden som klar och den böjda pilen återöppnar den. Håll pekaren över en ikon för att se åtgärdens namn.

Verktygen för en markerad nod visas inne i Charts, även när Score är öppet under diagrammet.

Dra panelens rubrikrad och släpp vid den markerade kanten för att docka den. Släpp inne i arbetsytan för att låta panelen flyta. **Window → Arrange panels** väljer också placering. När greppet har fokus dockar **Alt + piltangent** panelen åt det hållet, och **Alt + F** gör den flytande. Maximera en panel från rubrikraden. **Escape** eller panelens återställningsknapp återgår till layouten och sätter fokus på maximeringsknappen. Ändringar av arbetsytan sparas separat från diagrammet.

Dra rubrikraden på **Stage** eller **Charts** till den andra vyns rubrikrad eller mitt för att byta plats på dem. Dra till en markerad kant för att placera vyerna bredvid eller ovanför varandra. Om bara en vy är öppen öppnar kantdockning den andra. Dra avdelaren mellan vyerna eller fokusera den och använd piltangenterna för att justera storleken. Du kan också placera vyerna med **Alt + piltangent** på rubrikradens grepp eller välja placering och storleksfördelning under **Window → Arrange surfaces**. Sidofältet kan krympa för att ge båda vyerna plats i ett mindre datorfönster. I ett brett fönster går det att dra båda vyerna även när arbetsytan är låg. Om höjden blir för liten för en sparad stapling visas vyerna bredvid varandra tills höjden räcker igen. På en smal skärm växlar du mellan **Charts** och **Stage**. Den sparade delningen används när båda ryms igen.

Gör **Stage** eller **Charts** flytande genom att dra i rubrikraden och släppa där fönstrets kontur visas, till exempel över **Score** eller **Inspector**. Flytande fönster fungerar även i en bred, låg arbetsyta när fönstrets minsta höjd ryms. Släpp på **Floating**-målet eller välj **Floating** under **Window → Arrange surfaces** för att använda fönstrets sparade eller förvalda position. Du kan också trycka **Alt + F** när rubrikradens grepp har fokus. Flytta fönstret genom att dra i rubrikraden och ändra storlek från det nedre högra hörnet. Båda greppen fungerar med piltangenterna. När fönstren överlappar kan du välja **Bring Stage to front** eller **Bring Charts to front** i samma meny. Dra rubrikraden till en markerad kant eller använd **Alt + piltangent** för att docka fönstret igen. Om draget börjar vid kanten kan du flytta fönstret längs kanten. För att docka vid samma kant, för pekaren bort från den och sedan tillbaka. Storlek och läge sparas och återställs när arbetsytan ryms igen efter en tillfälligt smal vy.

Välj **Maximize Stage panel** eller **Maximize Charts panel** i rubrikraden för att ge vyn den centrala arbetsytan och fortsätta redigera där. Samma val finns som **Maximize Stage** och **Maximize Charts** under **Window → Arrange surfaces**. Välj **Restore Stage panel** eller **Restore Charts panel** i rubrikraden, eller tryck **Escape**, för att återgå till den sparade layouten. **Stage settings** återgår till dockningslayouten och visar Inspector. **Stage fullscreen** öppnar Stage i presentationsläge i helskärm.

Släpp en panel på en annan panelrubrik för att gruppera dem som flikar. Du kan också välja **Tab with panel** under **Window → Arrange panels**. Dra i den fria delen av rubrikraden för att flytta, docka eller låta hela gruppen flyta. Dra i greppet för att flytta den aktiva fliken för sig. **Alt + Shift + piltangent** dockar hela gruppen och **Alt + Shift + F** gör den flytande. Använd piltangenterna för att byta aktiv flik. **Fold tab group** fäller ihop gruppen. Du kan återvända till en flik med den pågående redigeringen kvar.

Öppna **Window → Layout sets** och välj **Diagram**, **Interactive explanation**, **Animation** eller **Movie scripting**. **Save current layout** sparar den aktuella placeringen, storlekarna, flikgrupperna och synligheten under ett eget namn i arbetsytan. Välj en sparad layout och klicka på pennan för att döpa om den eller papperskorgen för att ta bort den. **Window → Stage tools** visar eller döljer ritpaletten utan att stänga Stage.

I mallen **Pixel arcade**, välj **Window → Layout sets → Movie scripting → Apply layout**. Nu visas Stage i mitten, Score nedanför och Code bredvid. Kontrollera att **Movie** och **Pulse twins** är valda. Granska koden, välj **Allow saved source** och sedan **Preview Stage → Play**. Klicka på scenen för att söva och väcka robotarna. Öppna **Script channels** i Score. Kanalerna 2 och 3 visar samma bild, **Scout**, med olika storlek och vinkel. Återställ filmen och kontrollera att Cast innehåller de sparade originalen och filmskriptet. Skriptet bygger upp robotarna igen när du startar filmen.

Om en annan flik döper om eller tar bort layouten medan du redigerar den visas en konflikt. Avbryt och öppna redigeringen på nytt för att granska den sparade layouten. Ett påbörjat namnutkast finns kvar i fältet tills du stänger det.

Öppna **Stage settings** i Stage-rubriken för att ange presentationsramens bredd, höjd och bakgrund. I Build går det att markera och flytta sprites även utanför ramen. **Fit Stage** visar både ramen och objekten. **Preview Stage**, Score-förhandsvisning och Stage-helskärm visar ramen beskuren till projektets mått. I helskärm kan du spela, pausa och återställa Score när projektet har en scen. **Export Stage** sparar bildrutan som SVG eller PNG med ramens exakta mått. En enfärgad rambakgrund kan väljas bort i exportdialogen.

Välj **Add text** i Stage-verktygen eller tryck **T** när Stage har fokus. Klicka för att placera texten, eller dra ut en ruta. Använd **Edit content** i Cast för att redigera delad text och typografi eller en forms fyllning och kontur. **Place on Stage** placerar ytterligare en instans av samma medlem.

Flytta Score-spelhuvudet till önskad bildruta. Välj en medlem i Cast, välj kanal och tryck **Place at Score frame**. Spriten och dess spann sparas i ett steg. Spannet börjar på den visade bildrutan och ryms fram till nästa upptagna spann eller scenens slut. **Undo** tar bort båda. Om bildrutan redan är upptagen kan du välja en annan kanal eller bildruta.

Välj **Hide channel** på en Score-kanal för att dölja dess sprites på Stage medan du redigerar. **Solo channel** visar bara den valda kanalens sprites i scenen. Stäng av Solo för att återgå till de tidigare Hide-valen. Valen gäller den lokala redigeringsvyn och tillämpas bara när Stage visar den scenen. Stage Preview, export och Player visar den ordinarie scenen.

Välj en sprite och öppna **Remove sprite** i Inspector för att ta bort instansen och dess Score-intervall, nyckelbilder och Behavior-kopplingar. Cast-originalet, diagramnoden och den sparade fysikkroppen är egna objekt. Om en sparad Behavior använder instansen som meddelandemottagare eller jämför en händelse med ett ID som försvinner, visar dialogen vilken Behavior som behöver ändras eller kopplas loss. Välj ett intervall eller en kanal i Score för **Remove span** eller **Remove channel**. En sprite utan intervall visas som en vanlig otidsstyrd instans på Stage. **Undo** återställer hela borttagningen i ett steg.

När en sparad Behavior använder ett händelse-ID från en scen, ett intervall eller en koppling som borttagningen skulle rensa visar Score vilken källa som behöver ändras. Byt ID i jämförelsen eller koppla loss det berörda skriptet först.

Högerklicka på en sprite på Stage eller ett spann i Score och välj **Script**. Inspector öppnar **Sprite Behaviors** för själva objektet eller **Span Behaviors** för det valda spannet. Du kan också fokusera objektet eller spannet och trycka **Skift + F10**. Välj **New Behavior** och **Save and attach** för att spara ett nytt skript på det valda målet i ett steg.

Öppna **Sprite Behaviors → Activation preset** i Inspector för att lägga till ett färdigt skript. Välj en Score-markör och tryck **Add marker activation Behavior**. För en visuell effekt anger du **Activation opacity (%)** och väljer **Add opacity activation Behavior**. Granska källan, välj **Allow saved source** och markera **Enabled** på kopplingen. Öppna **Preview Stage** och klicka, tryck eller aktivera spriten med Enter eller mellanslag. Samma definition kan återanvändas med olika värden på olika sprites. Mottagaren granskar källan när Player-paketet öppnas. [Spriteaktivering i Visual Nerve Script](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-stage-activation)

Öppna **Behaviors** i Cast och välj dokumentikonen med plustecken (**New Cast script**) för att spara en återanvändbar källa. Klicka på skriptets namn för att redigera källan. Dra en sparad definition till en sprite på Stage, ett spann i Score eller en bildruta på **Frame code** eller Score-linjalen. Välj **Attach Behavior** på definitionen om du vill ange målet med tangentbord eller touch. Redigeraren öppnar den nya kopplingen. Ange parametrarna, granska källan och välj **Enabled**. En koppling till ett spann gäller just det spannet och följer med om det flyttas. Använd kopplingens rad under **Behaviors** i Cast för att öppna den igen.

Öppna **Window → Behavior diagnostics** för att följa körningsspåret även med Score stängt. Filtrera på källa, mål eller händelse. Välj **Inspect source** för att se den fångade revisionens kod vid rätt rad och kolumn. Välj **Use event in trial** för att prova radens händelse, eller öppna **Handler trial** och ange ett eget testevent. Testet visar observerade värden, föreslagna effekter och eventuella diagnoser. Det skriver varken till projektet eller körningen.

Spara följande Studio Behavior och välj ett `spriteActivated`-event för provet.

```text
parameter level as number

on spriteActivated
  set opacity of sprite to level + 1
end
```

Ange 39 i **Parameter level** och välj **Run isolated trial**. Resultatet visar en föreslagen opacitet på 40 procent. Prova samma källa och händelse med värdet 100. Diagnostiken pekar då på raden där opaciteten hamnar över 100 procent.

För att prova samma fel i uppspelning fäster du källan på en Stage-sprite, anger 100, godkänner den sparade källan och aktiverar bindningen. Öppna **Preview Stage** och klicka på spriten. Studio visar **Paused on Behavior fault** och behåller den felande händelsen i diagnostiken. **Reset faulted run** börjar om från den granskade körningen. Välj **Stop faulted run** om du vill ändra det sparade parametervärdet och starta om med den nya revisionen.

Slå på **Select multiple spans** i Score och välj de spann du vill redigera tillsammans. Du kan också växla markeringen för ett spann med Skift-klick. Dra i mitten av ett markerat spann för att flytta gruppen i tid eller mellan kanaler. Dra i en kant för att trimma samma kant på alla valda spann. Under **Selected Score spans** kan du också ange ändringen i bildrutor och kanaler. **Undo** återställer hela gruppen.

Fäll ihop effekt- och ljudraderna med pilen bredvid **Channels** för att se fler spritekanaler. Dra de två strecken i högerkant åt höger för att förlänga ett spann. Nyckelbilder och Cast-byten fördelas över den nya längden. Ångra och dra igen med **Alt/Option** eller **Ctrl/Cmd** nedtryckt från början. Då behåller nyckelbilderna och bytena sina tider. Förhandsvisningen visar sista synliga bildrutan och spannets längd. Med fokus på spannet kan du också trycka **Skift+vänsterpil** eller **Skift+högerpil** för att flytta slutet en bildruta i taget. Hela gruppen stannar innan något spann överlappar ett annat eller förlorar en nyckelbild. För att ge alla markerade spann samma slut, flytta spelhuvudet till den sista bildrutan och välj **Edit Score → Extend Sprite** eller tryck **Ctrl+B** (**Cmd+B** på Mac). Om något spann inte får plats avvisas hela kommandot.

Välj ett animerat spann i Score och ändra dess start eller slut. **Apply range** behåller nyckelbildernas avstånd från spannets början. **Scale animation** fördelar dem över spannets nya längd. För flera valda spann anger du kant och antal bildrutor under **Scale edge** och **Scale by frames** och väljer **Apply scale**. Nyckelbildernas värden och easing följer med. Om två nyckelbilder på samma spår skulle hamna på samma bildruta avvisas hela ändringen. Prova ändringen med Score-spelhuvudet. Ett **Undo** återställer både spannet och nyckelbildernas timing.

Flytta Score-spelhuvudet till bildruta 10, välj **Add tempo point** och spara **2×**. Bildruta 10 visas vid den ordinarie tidpunkten. Därefter tar varje steg hälften så lång tid fram till nästa tempopunkt. Lägg **1×** vid bildruta 20 för att återgå till normal takt. Testa genom att starta om uppspelningen med de sparade punkterna. Samma simuleringsscenario behåller sin egen klocka, kö och fysik. Välj en punkt på **Tempo**-spåret för att flytta, ändra eller ta bort den.

På spåret **Transitions** i Score kan du klicka på en tom bildruta eller dra mellan två bildrutor för att välja start och längd. Dra från bildruta 4 till 8, välj **Fade in** i dialogen **Add transition** och spara. Med tangentbordet fokuserar du tidslinjen på spåret och trycker Enter för att lägga en övergång vid spelhuvudet. Välj en befintlig punkt för att redigera den. Dra spelhuvudet till 4, 6 och 8 för att se innehållet dolt, halvtonat och fullt synligt över den sparade Stage-bakgrunden. Välj **Fade out** för att tona bort innehållet. Slutläget gäller fram till nästa övergång eller scen. **Undo** återställer ändringen, och Stage-export och Player använder samma toning.

Prova sedan [en övergång mellan två bilder](../hugo/content/help/studio-templates.md#combine-two-pictures). Låt en ny bild börja på bildruta 10 och ligga kvar till och med 22. Dra från 10 till 22 på **Transitions**. Välj **Wipe**, **Left** och **Previous frame**. Under **Transition area** väljer du **Custom**. Sätt **Left** och **Top** till 25 procent samt **Width** och **Height** till 50 procent. Spara och gå till bildruta 16. Inuti rutan ska den nya bilden synas i högra halvan. Utanför rutan syns den nya bilden direkt. Byt till **Push** för att förskjuta båda bilderna eller **Dissolve** för att blanda dem. Med **Source scene** och **Source frame** kan du även välja en annan sparad bild. Om den ligger i en annan scen följer hela den scenen och dess beroenden med till Player när övergångarna är påslagna.

Klicka på en bildruta på spåret **Frame code** i Score för att öppna **Code** där. Välj **New Behavior**, skriv skriptet och välj **Save and attach**. Källan blir återanvändbar i Cast och kopplingen gäller den valda bildrutan. Granska den sparade källan innan du aktiverar kopplingen. Med tangentbordet fokuserar du tidslinjen på spåret och trycker Enter för att öppna den markerade bildrutan.

Välj **Add media** i Cast och importera ett ljud i WAV, MP3, Ogg Vorbis, Ogg Opus eller FLAC och en MP4- eller WebM-video som webbläsaren kan spela upp. Öppna **Preview media** för att granska originalet. Placera videon på **Stage** eller välj **Place at Score frame** för att lägga en instans på en vald kanal vid spelhuvudet. Välj **Place audio at Score frame** för att lägga ljudet på ett eget namngivet spår. Välj ljudspåret eller videospannet i Score för att ändra start, slut och volym. **Play** och **Pause** styr båda klippen. **Hold** stannar presentationen och klippen som följer Score. Med [ett filmskript](../hugo/content/help/visual-nerve-script.md#play-a-video-and-queue-a-soundtrack) kan video och ljud fortsätta medan Score står stilla. Dra spelhuvudet och kontrollera att videon visar den sökta bildrutan medan ljudet är tyst. Exportera scenen som Player-paket och öppna det utan Studio för att prova samma klipp.

**Vänta direkt i Score.** Placera tre sekunder av ett ljud i Score och sätt en markör vid 1000 ms i Cast. Öppna ruta 0 i raden **Tempo** och välj **Wait cue → Wait for media**. Välj ljudet i **Media source** och markören i **Wait until**. Behåll **Continue in this scene**. Lägg en väntan till på ruta 1 och välj **End of clip**. Prova **Preview Stage → Play**. Ljudet ska spela vidare från markören medan ruta 1 syns. Ingen kod behövs.

**Vänta på den andra signalen.** I *Sista färjan · Två signaler* importeras tre markörer från WAV-filen. Öppna **Cast → Preview media**. Första **Avgång** ligger vid en sekund. Den andra markören saknar namn och den tredje heter också **Avgång**. I filmskriptet **Resan** startar `on startMovie` ljudet på kanal 1. Den andra avgångssignalen släpper väntan i Score. Efter överfarten kan du öppna **Behavior diagnostics**, välja händelsen vid 3000 ms och prova **Use event in trial**. Provet ska ge signalen `depart`. Se [guidens kortare exempel](../hugo/content/help/visual-nerve-script.md#count-matching-cues-in-a-recording) och `frontend/tests/studio-e2e/media-transport.spec.ts`.

**Fortsätt vid en ljudmarkör.** Välj ett WAV-original i Cast och öppna **Preview media**. Dra spelhuvudet till valfri position. Välj **Add cue at playhead**, ange 1000 i **Cue time (ms)** och skriv Intro i **Cue name**. Spara med **Save cue point**. Prova [filmskriptet med två väntelägen](../hugo/content/help/visual-nerve-script.md#wait-for-a-cue-point-and-the-end-of-a-sound). Ljudet spelar vidare när Score väntar. Första väntan släpper vid Intro och den andra vid ljudets slut.

**Spela bara ett utsnitt.** Öppna ljudklippet eller markera videospannet i Score. Välj ett original som är minst tre sekunder långt och en placering som har plats för två sekunder. Sätt **Source in (frames)** till 30 och **Source out (exclusive)** till 90. Välj **Save audio clip** eller **Apply range**. Klippet börjar vid en sekund och slutar precis före tre sekunder. **Undo** återställer de tidigare värdena. Granska **Included audio and video originals** före delning. Utsnittet styr vad som spelas upp och hela originalfilen följer med i paketet.

I provfilmen *Sista färjan* styr knappen **1–3 s** samma videointervall med kod. Under de två sekunderna hör du först en sekund musik från tre sekunder in i låten, sedan en sekund från en halv sekund in. **Till start → Spela** återställer hela filmen. Se [exemplet med två ljudutdrag ur samma original](../hugo/content/help/visual-nerve-script.md#play-part-of-a-recording).

Prova [panorering och toning](../hugo/content/help/visual-nerve-script.md#pan-and-fade-a-sound) med hörlurar. Välj **Fade in**. Ljudet ska stiga till 80 procent i vänster kanal under två sekunder och sedan flyttas till mitten. Välj **Fade out** och därefter **Fade in** igen. Kontrollera att nivån kommer tillbaka även när den förra toningen gick hela vägen ner till noll.

Starta köexemplet, pausa efter att Score har börjat och välj **Verify replay**. Tidpunkten visas när den fångade körningen har återskapats med samma klockor, köer, Score och behandlade indata. Välj **Play** för att fortsätta därifrån. Samma kontroll finns i fristående Player för en pausad eller avslutad körning i den aktuella sessionen.

Markera en sprite och öppna **Rendered properties** i Inspector för att se aktuell position, rotation, skala, fyllningsfärg eller färgton och opacitet. **Source** visar om värdet kommer från **Static**, **Animation**, **Behavior**, **Physics** eller **Binding**. Gå över den första nyckelbilden för att se när **Animation** börjar leverera värdet. En Behavior-effekt som gäller den visade spriten syns även när spriten saknar ett Score-spann.

Placera en ny form på Stage i köexemplet. Markera formen och välj **Property bindings → Add binding** i Inspector. Välj **Work · Queue length** som **Source value** och **Opacity** som **Target property**. Ange källans minimum `0` och maximum `24`, sedan `0.25` under **Output from** och `1` under **Output to**. Välj **Save binding** och starta en körning. Följ **Current source value**, **Current output** och **Binding** under **Rendered properties** när kön ändras. Vid 12 väntande är opaciteten 62,5 procent.

Pausa körningen och använd **Preview** på en annan Score-bildruta. Bindningen läser fortfarande värdet från den pausade körningen. Välj **Return to live Score** för att återgå. Om du sparar ett nytt intervall medan körningen finns kvar använder Stage det gamla intervallet fram till nästa nya körning. Före första körningen, eller om källan saknas, visas spritens sparade opacitet. [Köexemplet](../frontend/tests/fixtures/studio/queue-score.json)

Skapa en markör i Score och välj **Add button** i Stage-verktygen. Ange knappens etikett och målmarkör. I **Preview Stage** och Stage-helskärm går knappen till markören med mus, touch, Enter eller mellanslag. En bildexport visar knappens utseende.

## Fånga ett klick och låt nästa gå vidare

1. Öppna **Window → Layout sets → Movie scripting → Apply layout**. Spara [stämpeln](../hugo/content/help/visual-nerve-script.md#switch-primary-handlers-during-playback) som filmskript. Granska och tillåt skriptet. Välj **Preview Stage → Play**.
2. Klicka på två olika ställen. Den första punkten ligger kvar. Släpp **R** med Stage i fokus och klicka igen. Punkten visas nu på den nya platsen.
3. Öppna **Window → Behavior diagnostics → Trace → Primary handlers**. Kontrollera att `mouseDownScript` är frånkopplad men att `keyUpScript` fortfarande är `reset`. Välj ett tidigare tryck och **Use event in trial**. Det inspelade valet `stamp` ska ligga kvar i provet.
4. Välj **Pause → Verify replay** och gör samma prov i exporterad Player. För att prova flera nedtryckningar på samma tidssteg, se [REST och MCP](STUDIO_DEV_MCP.md#switch-primary-input-scripts).

## Rita en linje mellan tryckpunkten och pekaren

1. Placera två rektanglar på Stage med en lucka emellan. Välj **Window → Layout sets → Movie scripting → Apply layout**.
2. Spara [exemplet med stödlinjen](../hugo/content/help/visual-nerve-script.md#read-the-pointer-from-another-script) som filmskript. Granska och tillåt källan. Välj **Preview Stage → Play**.
3. Tryck på A, dra över mellanrummet till B och släpp. Linjen utgår från tryckpunkten på A och försvinner vid uppsläpp. Prova även att dra utanför bilden.
4. Välj **Pause → Window → Behavior diagnostics**. Välj ett timeranrop från dragningen. Jämför den aktuella positionen med tryckpunkten och kontrollera att A står kvar som ursprung när pekaren når B. Välj **Verify replay**.

## Stega och spela upp en del av filmen

1. Öppna **Light trails**. Håll ned Skift och dra över linjalen i Score. Välj **Loop selected frames** i **Frame action**, ange 30 som **First frame** och 59 som **Last frame** och bekräfta. Kontrollera att filmen börjar på 30 och går tillbaka till 30 efter 59. **Window → New Score Window** ska visa samma intervall.
2. Välj **Pause** och använd **Step backward** och **Step forward**. Prova att gå bakåt från 30 till 59. Scenen uppdateras direkt. En liveförflyttning kör rutans skript och signaler. Modellens klocka går framåt även vid steg bakåt.
3. Välj **Preview frame** och stega i förhandsvisningen. Kontrollera att den levande filmens bildruta och klocka står still. Välj **Return to live Score**, följt av **Verify replay**.
4. Välj **Clear loop** och sedan **Play**. Filmen fortsätter förbi 59. **Reset** tar bort loopen och återställer startläget. En köad åtgärd som **Next frame on Play** måste spelas upp före nästa direkta steg.
5. Prova högtalarikonen **Master volume** i en film med ljud. Ändra nivån med piltangenterna. Välj **Mute** två gånger och kontrollera att den valda nivån kommer tillbaka. Stäng reglaget med Escape. Jämför ljudklippens sparade nivåer före och efter.

Jämför [Getting Started with Director, s. 25](https://www.manualslib.com/manual/389800/Macromedia-Director-Mx-2004-Getting-Started-With-Director.html?page=25) och [s. 26](https://www.manualslib.com/manual/389800/Macromedia-Director-Mx-2004-Getting-Started-With-Director.html?page=26).

## Arbeta i två Score-fönster

1. Öppna **Blank Studio** och rita en rektangel på Stage. Välj den i Score och ange **First frame** 0 och **End frame (exclusive)** 6. Spara med **Apply range**.
2. Välj **Window → New Score Window**. **Score 2** öppnas flytande. Ändra storlek eller docka det ovanför arbetsytan. Ställ zoom på 200 % i **Score 2** och rulla till ruta 70. Kontrollera att den första vyn fortfarande visar början i 100 %.
3. Dra den tredje rutan av rektangelns spann från första fönstret till ruta 70 i samma kanal i det andra. Släpp när förhandsvisningen ligger på rutorna 68–73. Ångra en gång och gör om. Båda fönstren ska visa samma ändring med bibehållen zoom och rullning. Prova även att avbryta ett drag med Escape.
4. Fäll ihop effektspåren i bara ett fönster med pilen vid **Channels**. Klicka på en placering i Cast och kontrollera att den visas i det senast använda synliga Score-fönstret. På en smal skärm kan du växla mellan fönstren via **Window**.

[Using Director MX 2004, s. 19](https://manualmachine.com/macromedia/directormx2004/22628981-use-manual/) beskriver ett andra Score-fönster och hur man drar sprites mellan vyer av samma film.

## Redigera hela bildrutor och valda rader

1. Skapa **Light trails**. I **Score**, håll ned **Shift** och dra på linjalen. Välj **Whole frames** i dialogen. Ange 30 som **First frame** och 59 som **Last frame**. Kontrollera att 30 bildrutor är markerade. Avbryt.
2. Öppna **Edit Score → Edit Frames…**. Välj **Copy Frames** och **Selected rows**. Kopiera ruta 30 till och med 59 på raderna **Aurora** till **Ember**.
3. Öppna dialogen igen. Välj **Paste Frames**, ruta 150 och **Aurora** som första målkanal. Avmarkera **Shift later frames**. Klistra in och jämför rörelsen på rutorna 150–179 med 30–59. Markören **Half turn** ligger kvar på 180. Ångra en gång.
4. Välj **Insert Frames** och **Whole frames**. Lägg till 30 rutor efter ruta 59. Markören **Half turn** ska nu ligga på 210 och vänteläget på 390. Ångra. Markören och vänteläget går tillbaka till 180 och 360.
5. Prova **Shift** och dra från en tom cell i ett glest Score för att välja flera rader. Från tangentbordet kan du fokusera linjalen och trycka **Enter**.
6. Välj **Delete Frames** för rutorna 210–229 på enbart **Aurora** och **Ember**. Avmarkera **Shift later frames** så att du får en lucka på 20 rutor. Klistra in de 30 rutorna från steg 2 vid ruta 210 med **Aurora** som första målkanal. Avmarkera **Shift later frames** och välj **Fit empty frames only**. Kontrollera att 20 rutor klistras in, att båda ljusen fortsätter som tidigare vid 230 och att urklippet fortfarande innehåller 30 rutor.

[Using Director MX 2004, s. 21–22](https://manualmachine.com/macromedia/directormx2004/22628981-use-manual/) beskriver markering från linjalen och tre sätt att klistra in. Studio använder samma längd för alla valda rader när en kopia kortas till en lucka.

## Navigera mellan hamnen och fyren

1. Välj **Blank Studio → Cast → Add panorama**. Öppna [archipelago.mov](../frontend/tests/fixtures/studio/archipelago.mov). I den här provfilen finns två vyer och en länk i vardera riktningen.
2. Välj **Test links**. Dra för att se dig omkring, skrolla för att zooma och tryck Home för att återställa kameran. Klicka på fyren och använd Tab och Enter för att återvända till hamnen.
3. Välj **Back to map → Save panorama**. Placera samma medlem två gånger på Stage. Öppna **Preview Stage** och vänd den ena kameran. Den andra ska stå kvar.
4. Exportera Stage som SVG och jämför utsnittet med det du såg. Exportera sedan ett Player-paket och prova länkarna offline. Se [vad som går att konvertera](STUDIO_QTVR.md).

## Postflyg

I [Postflyg](../frontend/tests/studio-e2e/postflyg-movie.ts) är kuvertet och texterna sparade i Score. **Luftpost** finns som en animerad GIF i Cast. Ett enda filmskript skapar de två frimärkena under uppspelningen.

1. Öppna **Cast → Behaviors → Flygledaren**. Granska och tillåt skriptet. Välj **Preview Stage → Play**. På första rutan ritar `on startMovie` flygplanet och placerar **Luftpost** två gånger. Det vänstra frimärket visar fyrens blinkning på bild 2. Det högra fortsätter att spela medan Score står still.
2. Välj **Spela**, **Pausa**, **Fyrblink** och **Början**. De styr det vänstra frimärket. Klicka tre gånger på **Lager** för att lägga det framför, bakom och bredvid det högra frimärket. Placeringen behåller sin bildruta och paus.
3. **Byt ut** ger kanalen en poststämpel. **Ta bort** lämnar en tom plats. **Ny tur** placerar GIF-filen på nytt och startar en ny uppspelning. Pausa körningen, välj **Verify replay** och exportera som PNG eller SVG. Efter **Reset** är frimärkena borta. Det sparade originalet finns kvar i Cast.

På en tom Stage kan du själv skapa en liknande scen med **Cast → New movie script**. Döp först en animerad GIF i Cast till **Luftpost**. Granska, tillåt och aktivera skriptet före uppspelning.

```text
on startMovie
  place sprite 1 from member "Luftpost" at 24, 24 size 240, 135
  place sprite 2 from member "Luftpost" at 284, 24 size 240, 135
  pause gif sprite 1
end
```

[Styr GIF-sprites från kod](BEHAVIOR_LANGUAGE_CONTRACT.md#animated-gif-sprites) · [Prova genom REST och MCP](STUDIO_DEV_MCP.md#place-an-animated-gif-from-a-movie-script)

## Skymningspost

I [Skymningspost](../frontend/tests/studio-e2e/skymningspost-movie.ts) flyger ett luftskepp över fyren. [GIF-filen](../frontend/tests/studio-e2e/skymningspost.ts) består av 36 bildrutor. En blinkning byter färg på plats 30 i en lokal färgtabell. Grundpaletten **Solnedgång** har därför separata färger för den släckta och den tända lampan. **Månsken** ger dem nya färger under toningen.

1. Öppna provfilmen och välj **Preview Stage → Play**. Klicka på **Kväll**, **Toning** eller **Natt**. Leta efter fyrens blinkning. På ruta 210 väntar Score på ett klick på Stage eller en tangent. Pausa och välj **Verify replay**.
2. Jämför samma film på ruta 0, 90 och 120 med **Preview**. På ruta 90 är paletten halvvägs till natt. Stäng av palettkanalen för att se GIF-bildrutornas egna färger. Slå på den igen och jämför med en export till PNG eller SVG.
3. Prova egen import i **Blank Studio → Cast → Add image**. Välj en GIF och sedan **Import as → Animated GIF** och **Image options → Import embedded palette**. Markera **Use as movie palette**. För Skymningspost blir det 32 färger, en enda sprite och 90 rutor i Score. Väljer du **PNG sequence** får varje vald bildruta ett eget original i Cast.
4. Välj flera PNG-, JPEG- eller WebP-filer i samma filval. Välj **Convert selected images** och prova **Color depth**, **Dither** och **Trim white space**. För lika stora bilder beskärs bara ytterkanter som är helt vita i samtliga valda bilder. Avmarkera en bild i filmremsan för att jämföra. Olika stora bilder beskärs var för sig.

Se [GIF-paletter i Studio](STUDIO_DEV_MCP.md#use-gif-palettes) och [Using Director, s. 45](https://www.easymanua.ls/macromedia/director-mx-2004-using-director/manual?p=45).

## Färgrymd

I [Färgrymd](../frontend/tests/studio-e2e/bitmap-conversion-movie.ts) används samma Saturnusbild som original och i tre färgdjupsexempel. Välj **Preview Stage → Play**. Jämför **Original** på ruta 0 med **2 färger** på ruta 60, **Dither** på ruta 120 och **16 färger** på ruta 180. De två mittersta bilderna använder samma två färger. Med **Dither** bildar punkterna fler nyanser på planeten. Vid ruta 244 börjar en toning till paletten **Isljus** som avslutas på ruta 292.

1. Markera **Saturnus.png** i Cast och öppna pilen **Image options** vid **Add image**. Välj **Convert selected image**.
2. Välj **Color depth → 1-bit**, **Dither** och **Trim white space**. Förhandsvisningen visar originalet på 664 × 376 pixlar och kopian på 640 × 352. De tolv vita kantpixlarna på varje sida tas bort före färgutjämningen. Med **Create copy** får bilden en egen plats i Cast och originalet finns kvar.
3. Prova **4-bit** med samma val för att återskapa **Affisch**. Ändra paletten i Score. De indexerade kopiorna följer färgbytet medan originalet behåller sina färger.
4. För att prova på en egen fil, välj **Image options → Import and convert** eller håll **Skift** nere när du släpper en PNG, JPEG eller WebP på Stage. **Import image** på Stage skapar både ett Cast-original och en sprite i Score. Ångra för att ta bort båda i ett steg.

Se [Convert a bitmap i hjälpen](../hugo/content/help/studio-templates.md#convert-a-bitmap) och [exemplet för REST och MCP](STUDIO_DEV_MCP.md#convert-a-bitmap).

## Lotsudden

I [Lotsudden](../frontend/tests/studio-e2e/indexed-png-fixture.ts) kommer hela landskapet från en indexerad PNG med 19 färgplatser. I bildfilen har stjärnorna samma färg som himlen och lampan samma färg som väggen.

1. Öppna **Cast → Lotsudden.png → Bitmap palette**. Välj **Restore original colors → Apply**. Stjärnorna försvinner. De ligger kvar på egna färgplatser i filen.
2. Välj **Use same indices → Apply**. Jämför ruta 0, 84 och 156 i **Score**. Nu kan stjärnorna lysa och lampan tändas oberoende av himlen och väggen. **Preview Stage → Play** visar toningarna. Hoppa med **Dag**, **Kväll** eller **Natt**. Vid ruta 240 börjar filmen om när du klickar i landskapet eller trycker på en tangent med fokus på Stage.
3. Prova **Remap to nearest colors**. Platser som har samma RGB i originalet följer nu samma färg. Ångra för att återställa kopplingen per plats.
4. Dra originalbilden till Stage eller välj **Cast → Add image → Import embedded palette**. Studio hittar 17 olika RGB-färger. Lämna **Use as movie palette** avmarkerat för att skapa ett nytt palettoriginal utan att byta filmens färger.

Se [Bitmap palette i hjälpen](../hugo/content/help/studio-templates.md#map-an-indexed-png) och [samma moment via REST och MCP](STUDIO_DEV_MCP.md#map-an-indexed-png).

## Solvarv

I [Solvarv](../frontend/tests/studio-e2e/solvarv-movie.ts) åker en linbana över fjällen. Den har en positionskurva och tre paletter i Cast. Välj **Preview Stage → Play**. Du kan hoppa direkt till varje del med knapparna på scenen.

* **Dag** börjar på ruta 24. Medan vagnen rullar tonar landskapet först till vitt på ruta 48 och sedan till dagpaletten på ruta 72. Öppna punkten i **Score → Palette** och välj **Fade through → Direct** för att se en direkt blandning av gryning och dag.
* **Natt** börjar på ruta 96. Vagnen står stilla i fyra sekunder. Efter två sekunder är landskapet svart. Prova **Pause** innan dess och exportera Stage till PNG och SVG. Färgerna från den pausade vyn följer med. Fortsätt med **Play**.
* **Gryning** på ruta 156 tonar direkt mellan natt och gryning under tre sekunder. Klicka på **Start** mitt i bytet för att avbryta det. Låter du filmen gå till ruta 192 kan du börja om genom att klicka på scenen eller trycka på en tangent.

För att göra en egen tidsstyrd toning, öppna en bildruta i **Palette** och välj **Palette effect → Between frames**. Ange sekunder i **Duration (seconds)** och välj **Direct**, **Black** eller **White** i **Fade through**. När du drar spelhuvudet visas målfärgerna direkt. Välj **Return to live Score** och **Play** för att se toningen. Läs mer i [guiden](../hugo/content/help/studio-templates.md#fade-through-black-or-white) eller prova [REST och MCP](STUDIO_DEV_MCP.md#time-a-palette-change-between-frames).

## Hamnpuls

[Hamnpuls](../frontend/tests/studio-e2e/palette-movie.ts) är en version av Neonhamnen där ett filmskript och fyra bildrutor delar en text på Stage. Öppna **Cast → Behaviors**. Granska **Hamnsignaler** och **Taktmätare** var för sig i **Code → Review saved source** och välj **Allow saved source** för båda om du vill köra dem. I den fristående spelaren finns båda under **Behavior sources**.

1. Välj **Preview Stage → Play**. I `on startMovie` placerar **Hamnsignaler** lanternan och texten **Bildtakt** från Cast på var sin skriptkanal. Skriptet ritar också fyrarnas ljus och en våg.
2. Klicka på **Dag**, **Skymning**, **Natt** och **Neon**. Under titeln ska du se 24, 29,97, 12 respektive 48 fps. På varje markör läser samma bildruteskript **Taktmätare** värdet med `the frameTempo`, uppdaterar texten på kanal 2 och ritar ett streck under aktuell knapp. På ruta 251 kan du klicka på scenen eller trycka på en tangent för att börja om.
3. Stoppa körningen. Klicka på ruta 24 i **Score → Tempo**. Välj **Tempo rate → Custom fps** och ange `15` i **Frames per second**. Välj **Save tempo point** och sedan **Return to live Score** om du granskar en enskild bildruta. Spela igen. Skymningen tar nu nästan dubbelt så lång tid och mätaren visar 15 fps. Du kan ange både `29,97` och `29.97` för att återställa värdet.

Samma skript fungerar med de sex snabbvalen. Stäng av **Tempo** för att jämföra med grundtakten 30 fps. Se [guiden](../hugo/content/help/studio-templates.md#set-a-custom-frame-rate) och [REST och MCP](STUDIO_DEV_MCP.md#save-a-score-tempo).

## Nattåget

[Nattåget](../frontend/tests/studio-e2e/wait-movie.ts) styrs helt från Score. Öppna projektet, välj **Preview Stage → Play** och prova följande i Studio eller i den fristående spelaren.

1. Klicka på scenen vid röd signal. På ruta 10 stängs dörrarna i 1,5 sekunder. Prova **Pause** under nedräkningen och fortsätt med **Play**.
2. Vid grön signal på ruta 30 trycker du på en bokstav. Tåget kör från ruta 60 med 37,5 bilder per sekund. Om du håller på att redigera en text, klicka först i scenen för att flytta fokus.
3. På ruta 120 kan du klicka, trycka på en tangent eller vänta åtta sekunder. Det första som händer skickar filmen till markören **Ankomst**. Knappen **Börja om** fungerar även under väntan.

För att göra en egen väntan, klicka på en bildruta i **Score → Tempo**. Välj **Wait cue → Wait for click or key** och välj **Click only**, **Key press only** eller **Click or key press** under **Input device**. Välj en markör under **Cue destination** och klicka på **Add cue**. För en tidsgräns, öppna samma bildruta igen, välj **Wait for duration** och ange antalet sekunder i **Wait duration (seconds)**.

Båda händelserna syns i **Cues**. Stäng av spåret och spela igen för att hoppa över väntetiderna. När du drar spelhuvudet visas den sparade bilden. Starta uppspelningen för att prova klick och tangenter. Se [guiden](../hugo/content/help/studio-templates.md#wait-for-a-click-key-or-timer) och [REST och MCP](STUDIO_DEV_MCP.md#wait-for-input-or-a-timer).

## Neonhamnen

[Neonhamnen](../frontend/tests/studio-e2e/palette-movie.ts) använder samma sprites i dagsljus, skymning och natt. Tre paletter ligger i Cast. Filmpaletten **Dag** bestämmer vilka RGB-färger som motsvarar platserna 0–8. Färger utanför paletten, till exempel bakgrunden bakom knapparna, ligger kvar.

1. Öppna **Cast → Behaviors → Hamnsignaler**. Läs koden i **Code → Review saved source**. Filmens `on startMovie` placerar en sprite från Cast-originalet **Lanterna** i masttoppen. Skriptet ritar också två ljus över tornen och en våg vid båten. Välj **Allow saved source** om du vill köra koden. I Player finns samma val under **Behavior sources → Hamnsignaler → Allow Hamnsignaler**.
2. Välj **Play**. **Skymning** tonar mellan två paletter från ruta 24 till 72. **Natt** byter palett på ruta 96 medan en Wipe rör sig över hamnen. **Neon** startar en cykel på ruta 132. Fönster, speglingar och signalljus byter färg var åttonde bildruta.
3. Stoppa körningen och använd **Preview** på ruta 48, 108 och 140. På ruta 108 är vänster halva natt och höger halva skymning. Exportera som SVG eller PNG och jämför. Förhandsvisningen visar sparad grafik. För att få med det som koden ritade, pausa under uppspelningen och exportera därifrån.
4. Öppna punkten på ruta 132 i **Score → Palette**. Kryssa i **Reverse**, spara och jämför ruta 140. Slå av **Palette** i spårrubriken för att se originalfärgerna. Ångra först avstängningen och sedan ändringen av riktning.
5. Skapa en egen variant i **Cast** med **Duplicate palette**. Byt färgen på plats 6 i kopian. Välj kopian som **Palette** på ruta 132 och behåll **Dag** som **Movie palette**. Se [guiden för paletter](../hugo/content/help/studio-templates.md#change-colors-on-score) och [exemplet för REST och MCP](STUDIO_DEV_MCP.md#change-colors-on-score).

## Fjälljus

[Fjälljus](../frontend/tests/studio-e2e/picture-transition-movie.ts) visar samma dal vid fyra tider på dygnet. Välj **Play**. Knapparna under landskapet går till markörer i Score. **Gryning** startar om förloppet. Filmen använder vektororiginal i Cast och behöver inga skript.

1. Öppna **Window → Close Charts** i Studio för att ge Stage hela bredden. Dra upp kanten på **Score** tills spåret **Transitions** syns. Välj **Preview Stage**.
2. Granska bildruta 45, 105 och 165 med **Preview frame**. Gryning och dag blandas mitt i **Dissolve**. **Wipe** visar dag till vänster och kväll till höger. **Push** flyttar kvällsbilden åt vänster medan natten kommer in från höger.
3. Klicka på övergången vid bildruta 150. Byt **Direction** till **Right** och **Source frame** från 125 till 10 i scenen **Dygnet**. Spara och gå tillbaka till ruta 165. Nu kommer natten från vänster och gryningen försvinner åt höger. Den nedre fjärdedelen ligger stilla eftersom övergångens höjd är 75 procent.
4. Prova **Undo**. Jämför samma bildruta i SVG och PNG. Stäng av **Transitions** och kontrollera att kvällsbilden vid ruta 105 täcker hela landskapet. Slå på spåret igen för att återställa övergångarna.

## Mot fyren

[Mot fyren](../frontend/tests/studio-e2e/score-effects-movie.ts) har tre scener och återanvänder fyrens vektororiginal i två storlekar. I **Behavior sources** i Player granskar och tillåter du **Farled**, **Etapp** och **Filmreglage** innan du trycker på **Play**.

1. Vid kajen ritar filmskriptet **Farled** linjen och tre punkter i `on startMovie`. Bildrutekoden **Etapp** markerar aktuell punkt. Välj **Se rutten**.
2. Sjökortet tonas in. En positionskurva flyttar färjan medan Score spelar musik med tempo 1,25×. Bildruta 89 går till filmens markör. **Visa filmen** hoppar direkt dit.
3. Prova **Paus**, **Spela** och **Till start**. Här styr ett skript videon och en egen ljudkanal medan Score väntar. **Till kajen** öppnar första scenen igen. Välj **Pause → Verify replay**.
4. I Studio, stoppa körningen och Alt/Option-klicka på den aktiva omkopplaren för **Cues**. Spela igen. Rutten finns kvar, men etappmarkeringen, intoningen och musiken på sjökortet försvinner. Videon har fortfarande musik. Ångra för att återställa de fem andra effektspåren på en gång. Jämför med **Hide Effects Lanes**, som bara ändrar vad du ser i Score.

## Vingparet

[Filmskriptet Flygledare](../frontend/tests/studio-e2e/vector-layer-movie.ts) visar två spegelvända placeringar av samma vektororiginal. Öppna **Behavior sources → Flygledare · v4** i spelaren, välj **Allow Flygledare** och tryck på **Play**.

1. Höger vinge täcker en del av titelbandet. I `on startMovie` placerar skriptet också en liten vinge på kanal 1 och ritar en linje. Den lilla vingen följer den högra vingens inställning.
2. Välj **Båda bakom**. Bandet syns över båda vingarna och linjen går framför den lilla. Välj **Vänster framför**. Bara den vänstra vingen får full opacitet och täcker bandet.
3. Prova **Pause → Verify replay** och jämför med en exporterad bild. I Studio kan du ändra det sparade läget för varje placering i **Inspector → Direct to Stage**. Banan och färgen är fortfarande gemensamma i Cast.

## Kvällslinjen

[Filmskriptet Bildmixer](../frontend/tests/studio-e2e/direct-stage-movie.ts) visar skillnaden mellan vanliga lager och **Direct to Stage**. Öppna **Behavior sources → Bildmixer · v4** i spelaren, välj **Allow Bildmixer** och starta filmen.

1. Välj **I lager**. Skylten *Kaj 4 / Fyrön* ligger i Score. Filmskriptet placerar en LIVE-sprite från Cast och ritar lampan och linjen.
2. Välj **Direkt på scen**. Färjan fortsätter över sundet medan bilden täcker skylten, LIVE-spriten och grafiken. Markeringen under den aktiva knappen ligger utanför videon och syns fortfarande.
3. Välj **I lager** igen. Kontrollera att skyltarna kommer tillbaka utan att filmen börjar om. **Från början** spolar tillbaka. Använd **Pause → Verify replay**.
4. Vill du själv ändra startläget, markera videon i Cast och ändra **Direct to Stage**. Varje placering av samma Cast-medlem följer valet.

## Läs spår ur filmen

1. Välj **Cast → Add media**. Öppna [MP4-provet](../frontend/tests/fixtures/studio/tracks.mp4) eller [WebM-provet](../frontend/tests/fixtures/studio/tracks.webm). Båda visar en enfärgad yta i 1,6 sekunder.
2. Välj filmen och öppna **Preview media → Audio & captions → Read embedded tracks**. Markera **Ship** och **Svenska**. Välj **Add selected tracks**.
3. Välj spår 3 och 4 i förhandsvisningen. Den ljusare tonen börjar efter 0,3 sekunder. Först visas *En färja*, sedan ett kort uppehåll och därefter *Över sundet*. Välj **Save as defaults**.
4. Läs spåren igen. De två sparade spåren ska vara markerade som redan tillagda. Originalet ligger kvar och spår 2 spelar det ursprungliga ljudet.

## Över sundet

[Filmen](../frontend/tests/studio-e2e/video-track-movie.ts) använder originalen från *Sista färjan*. **Överfarten** håller Score stilla men kör videon i en sexsekundersslinga. Granska och tillåt filmskriptet. Välj **Preview Stage → Play**.

1. Lyssna på **Kvällsvals** och läs den svenska texten. Välj **Frys / släpp bild**. Färjan stannar medan musiken och undertexterna fortsätter. Tryck igen. Bilden hinner ikapp.
2. Välj **Tyst · English**. Musiken tystnar och den engelska texten visas. Byt själv till **Kvällsvals** och **Svenska** i spårmenyerna. **Från början** spolar tillbaka filmen.
3. Välj **Pause → Verify replay**. Gör samma prov i exporterad Player. Öppna först **Behavior sources → Överfarten · v4** och välj **Allow Överfarten**.
4. För att prova dina egna filer väljer du videon i **Cast → Preview media → Audio & captions**. Lägg till ett ljud från Cast och en textfil i WebVTT- eller SRT-format. Välj **Save as defaults** efter att du provat kombinationen. Läs [anvisningarna för spårval](../hugo/content/help/studio-templates.md#choose-audio-and-captions-for-a-video).

## Fyrvakten

[Filmskriptet Lotsen](../frontend/tests/studio-e2e/lighthouse-movie.ts) använder två vyer med en länk åt varje håll. Om du importerar provfilmen **Fyrvakten** väljer du **Cast → Behaviors → Lotsen → Review saved source → Allow saved source**. Välj **Preview Stage → Play**.

1. I hamnen visar signalen **INVÄNTA SIGNAL**. `on startMovie` ställer in kameran, placerar tre textsprites från Cast och ritar rutten under bilden.
2. Klicka på pilen. Kameran zoomar in och signalen visar **FRI PASSAGE**. Skriptet avbryter det första vybytet med `cancelNavigation`.
3. Klicka igen. Nu ser du hamnen från fyren. Den gula punkten nedanför bilden flyttar till höger. Tryck Tab och Enter för att resa tillbaka.
4. Välj **Pause → Verify replay**. Prova samma resa i exporterad Player. Öppna först **Behavior sources → Lotsen · v4** och välj **Allow Lotsen**.

För att göra en egen variant med samma panoraman, följ [övningen för Archipelago](STUDIO_QTVR.md#control-the-crossing-from-a-movie-script).

## Spela en GIF på tre sprites

1. Välj **Blank Studio** och öppna **Cast → Add image**. Importera [dial.gif](../frontend/tests/fixtures/studio/dial.gif) med **Import as → Animated GIF**. Välj ett spann på 180 rutor. Dra samma medlem från Cast till Stage två gånger till och lägg uren bredvid varandra.
2. Behåll **GIF delays** till vänster. I **Inspector → GIF playback** väljer du **Fixed frame rate**, 2 bilder per sekund och startbild 4 för mittenuret. Välj **One per Score frame** och startbild 10 till höger. Bekräfta varje ändring med **Apply GIF playback**.
3. Spela upp. Vid **Hold** i Score stannar höger ur. De andra följer uppspelningstiden. Med **Pause** stannar alla tre. Prova **Verify replay** och upprepa i ett Player-paket.
4. I [Tre urverk](../frontend/tests/studio-e2e/gif-playback.spec.ts) styr ett filmskript vänster ur. Välj **Pausa**, **Kl. 6**, **Början** och **Fortsätt**. Den sista åtgärden går till bilden efter den pausade. Med **Spela / håll Score** kan höger ur röra sig även när vänster ur står stilla.

## Byt bild på en sprite i Score

1. Öppna **Blank Studio**. Klicka på **Add image** i **Cast** och välj [three-colors.gif](../frontend/tests/fixtures/studio/three-colors.gif). Spela upp de tre färgerna mot det rutiga underlaget. Välj **Cast to Time** med filens tider och start på bildruta 0.
2. I Score syns en sprite på en ny kanal. Prova ruta 14, 15 och 30. Rektangeln är först röd, sedan grön och till sist blå. Kanten är genomskinlig i alla tre bilderna.
3. Markera spannet och välj **Exchange Cast Member**. Ange ruta 9, välj den blå bilden, markera **This frame only** och välj **Apply exchange**. Klicka på ruta 8, 9 och 10. Bara 9 är blå.
4. På ruta 15 väljer du penseln **Edit current frame in Paint** i Inspector. Fyll rektangeln med gult och välj **Update Cast image**. Nu är rutorna 15–29 gula. Prova **Undo**, **Redo**, PNG, SVG och uppspelning i Player.
5. För att välja en stillbild ur GIF-filen, öppna den i Cast igen, välj en miniatyr, klicka på **Only this frame** och avmarkera **Place on Score**. Tryck på **Import to Cast**. För att använda redan sparade bilder, välj ett original i Cast och klicka på filmremsan **Cast to Time**.

I läget **PNG sequence** blir GIF-bilderna egna PNG-original. För att upprepa dem, lägg en markör vid början och använd **Loop to marker** i Score. Klockan följer Score. Vid 30 bilder per sekund får en bild som visas i 0,5 sekunder 15 rutor. En GIF-fördröjning på noll tolkas som 100 ms. Varje bild får minst en ruta.

## Gör en rörelse av tre placerade sprites

1. Välj **Blank Studio** och **Window → Layout sets → Animation**. Stanna på ruta 0. Rita en rektangel till vänster, en cirkel högre upp i mitten och en rektangel till höger. Kontrollera att de har varsin kanal i följd och börjar på ruta 0.
2. Markera den högra figuren och håll ned **Shift** när du klickar på de andra två. Högerklicka på en markerad figur och välj **Space to Time…**. Prova även **Edit Score → Space to Time…** med de tre spannen markerade.
3. Välj **Exposure → Fixed length**, **Frames per step** `1` och **Separation (frames)** `9`. Klicka på uppspelningsikonen. Rörelsen går från vänster till höger i kanalernas ordning även om markeringen gjordes i omvänd ordning.
4. Spara med **Space to Time**. Jämför ruta 0, 5, 10 och 20. På ruta 5 är den första rektangelns mitt halvvägs till cirkelns mitt. På ruta 10 byter spriten form till cirkel. På ruta 20 visas sista rektangeln. Dra en positionsnyckel på Stage för att ändra banan.
5. Ångra flytten och sedan omvandlingen. Alla tre figurer ska återkomma på sina ursprungliga kanaler. Markera bara första och sista spannet och kontrollera att dialogen förklarar varför kanalerna måste ligga intill varandra.

## Spela in en rörelse och justera banan

1. Välj **Blank Studio** och **Window → Layout sets → Animation**. Rita två cirklar bredvid varandra på ruta 0. Markera båda med Shift-klick och högerklicka på den ena. Välj **Record motion…**.
2. Börja med **Step recording**. Tryck på **Step forward**. Flytta den första cirkeln med piltangenterna och dra den andra med musen. Tryck på **3** på det numeriska tangentbordet för nästa ruta. **Review take** visar de båda rörelserna tillsammans. Välj **Start over**.
3. Byt till **Real-time recording**, välj **½×** och sätt **Last frame (inclusive)** till 60. Dra den ena cirkeln i en båge under cirka fyra sekunder. Båda cirklarna följer med. Släpp för att granska eller fortsätt tills inspelningen stannar.
4. Ange **Key spacing (frames)** `6`. På en ny bana med 61 rutor blir det 11 nycklar. Spela upp i ordinarie tempo. Med **Show motion path** kan du dölja banan. Välj **Edit frames** om du vill justera några enskilda lägen. Markera **End at starting position** i granskningen om båda ska återvända till sina utgångslägen. Välj **Save motion**.
5. Markera ett av spannen i Score och välj **Edit Score → Tweening…**. Ställ **Curvature** på `1`. Välj **Smooth changes** och, på en sluten bana, **Continuous at endpoints**. Klicka på ett segment, markera **Override curvature** och dra reglaget till `0` för en rak sträcka. Spela upp och spara med **Apply tweening**.
6. Ångra kurvändringen och därefter inspelningen. Båda figurerna ska vara tillbaka i sina ursprungliga lägen. Gör om båda ändringarna och jämför Stage med **Verify replay** och den exporterade Playern.

## Återanvänd vingslag i två sprites

1. Börja med en bildserie från **Cast to Time**. Välj sex bilder och fyra rutor per bild. Rita en oval som skugga under fågeln. Ge skuggan samma intervall, ruta 0 till och med 23, på en egen kanal. Lägg gärna till ett kort WAV-ljud på samma tid.
2. Markera båda spannen och välj **Edit Score → Film Loop…**. Du kan också dra filmikonen från Score till Cast. Välj först rutorna 4 till och med 11. Kontrollera de två vinglägena i förhandsvisningen. Avbryt och kontrollera att båda spannen är kvar.
3. Öppna på nytt med alla 24 rutor. Skriv **Wingbeat**, ta med ljudet och markera **Replace selection on Score**. Välj **Create Film Loop**. En sprite ersätter de två lagren och ljudet. Ångra och gör om ändringen.
4. Placera **Wingbeat** på en annan kanal vid ruta 9. Välj **Inspector → Film Loop playback** för den nya spriten. Sätt **Starting frame** till 12 och **Audio** till **Mute**. Spara. Förläng båda spannen till ruta 149 och ge fåglarna varsin bana med positionsnycklar.
5. Dra spelhuvudet till ruta 73. Båda fåglarna visar sitt valda startläge. Välj **Play**. Vingslagen upprepas var 24:e ruta medan fåglarna följer sina egna banor. Byt den ena till **Play once** och kontrollera att den behåller sista bilden. Ändra storlek och jämför **Scale to sprite**, **Crop from top left** och **Crop from center** i Cast.
6. Dubbelklicka på **Wingbeat** i Cast. Markera vingspannet i dess egen Score och välj **Exchange Cast Member**. Byt bilden på en enda ruta. Spara med **Save Film Loop** och spela upp båda fåglarna. Exportera och öppna i fristående Player.
7. Öppna **Wingbeat** igen och välj **Restore to Score…**. Återställ från ruta 0. De återställda spannen går att redigera separat på nya kanaler. Kontrollera att de två placeringarna också finns kvar. För att låta ändringar i de återställda spannen slå igenom i båda väljer du spannen, öppnar **Film Loop…** och anger **Wingbeat** i **Save to**.

## Rita en vinge och dela den mellan sprites

1. Öppna **Window → Vector Shape**. Döp originalet till **Wing**. Välj pennan med P. Klicka vid vingroten, dra vid överkanten och spetsen, dra vid underkanten och klicka på första punkten för att sluta formen.
2. Rita en nerv inuti vingen. Avsluta den öppna linjen med Enter. Välj linjär fyllning, ändra båda färgerna och växla till radiell. Prova konturens bredd och förhandsgranska med ögat.
3. Tryck V. Flytta spetsen. Håll Cmd eller Ctrl och dra i ett handtag. Markera flera punkter med Shift eller en ruta. Tryck R och klicka vid vingroten. Välj **Save and place on Score**.
4. Markera **Wing** i Cast och välj **Place at Score frame**. Flytta isär vingarna på Stage. Ge dem olika storlek och vinkel. Båda ska vridas runt vingroten.
5. Dubbelklicka på **Wing** i Cast. Ändra spetsen och spara med Cmd eller Ctrl + S. Båda vingarna ändras. Öppna sedan en av dem via **Inspector → Edit vector shape in Cast** och välj **Save as separate copy**. Ändra färg på kopian och spara. Den andra vingen ska behålla sin färg.
6. Ångra, gör om och öppna projektet igen. Jämför Stage med exporterad SVG, PNG och fristående Player. Prova även att lägga ut det sparade originalet från ett Movie-skript med `place sprite 1 from member "Wing" at 100, 100 size 160, 120` i `on startMovie`.

### Ge den sparade kopian ett eget skript

Prova även ett projekt där bara höger vinge har ett kopplat skript. Spara två vektorer i Cast med **Save as separate copy**. Döp dem till **Left** och **Right**. Flytta en punkt på **Right**. Låt ett Movie-skript placera dem.

```text
on startMovie
  place sprite 1 from member "Left" at 40, 40 size 160, 120
  place sprite 2 from member "Right" at 230, 40 size 160, 120
end
```

Markera **Right** i Cast och välj **Open Cast scripts**. Koppla följande skript enbart till den medlemmen. Granska och tillåt båda skripten.

```text
on castPointer
  if event.phase == "down" then
    remove sprite spriteChannel(event.spriteId)
  end if
end
```

Klick på vänster vinge ska lämna båda kvar. Höger vinge ska försvinna vid första klicket och inte ge fler händelser när du klickar där den låg. Välj **Reset** och starta om. Båda originalen finns kvar. Skriptet följer **Right** om du skapar fler placeringar av den medlemmen. I nästa prov väljs en enskild placering med kanalnumret i ett globalt filmskript.

## Rita en fjäril från ett filmskript

1. Välj **New diagram → Studio examples → Vector wings**. Öppna **Window → Layout sets**, välj **Movie scripting** och klicka på **Apply layout**. Välj **Movie** och **Butterfly wings** i Code. Granska och tillåt skriptet.
2. Läs `on startMovie`. En kontur och tre öppna banor bildar **Wing**. Filmen placerar samma teckning på kanal 1 och 2. Den vänstra vingen roteras 180 grader. **Thorax** och **Gold dust** är sparade vektororiginal i Cast.
3. Välj **Preview Stage → Play**. Kontrollera att timern flyttar två punkter på båda vingarna. Klicka på höger vinge. `on moviePointer` kontrollerar kanalen, kopierar **Wing** till **Solo**, läser en punkt och ett handtag, flyttar spetsarna och ändrar fyllningen till en blå radiell gradient. Vänster vinge fortsätter röra sig.
4. Klicka på den blå vingen så att båda följer **Wing** igen. Klicka på **Remove right wing** och sedan där vingen låg. Ingen ny kopia ska dyka upp förrän du väljer **Add right wing**.
5. Klicka på höger vinge igen, pausa och välj **Verify replay**. Kontrollera spetsarna och färgerna i SVG och PNG. Prova samma klick i fristående Player. **Reset** tar bort körningens vingar. Trädgården finns kvar på Score.

## Spegla och skeva en placering

1. Öppna **Signal yard**. Förhandsvisa bildruta 114. Välj **East signal** i listan **Stage sprite**. Kom ihåg fästets läge.
2. Klicka på speglingsikonerna under **Inspector → Sprite appearance**. Prova först **Flip horizontal** och sedan **Flip vertical**. Ändra **Skew (°)** till 30 och därefter −30. Bara höger arm ska ändras. Kontrollera fästet, även under uppspelning.
3. Prova 90°. Armen står på kant och saknar klickyta. Ändra till 180° så syns den upp och ned i förhållande till föregående spegling. Återställ vinkeln till 0 och stäng av speglingarna. Prova ångra, gör om och öppna igen.
4. Använd en asymmetrisk PNG med Matte över en knapp. Kontrollera att klick genom ett vitt urtag och ett genomskinligt hål når knappen på sina nya positioner i både Studio och Player. Jämför samma bildruta i SVG och PNG.
5. För en spegelbild i vatten, placera samma **Film Loop** en gång till. Välj **Flip vertical** på kopian, ge den lägre opacitet och prova 16° skevning. Ge bilden och speglingen samma lokala startbild. Spegla rörelsens Y-position runt vattenlinjen och byt tecken på rotationsnycklarna.

## Passa in en film på en sned duk

1. Placera en Film Loop på Stage. Stanna uppspelningen, markera en olåst sprite och välj fyrhörningen **Distort corners** längst ned i verktygspaletten. Dra ett hörn. Tryck **Escape** innan du släpper för att avbryta.
2. Fokusera övre vänstra hörnet. Tryck **Skift + högerpil** fem gånger och **Skift + nedåtpil** fem gånger. Hörnet ska ha flyttats 50 pixlar åt höger och nedåt på Stage. De tre andra ska ligga kvar oberoende av zoom och rotation. Prova att flytta alla fyra hörnen till en ritad filmduk. Kanterna får inte korsas.
3. Tryck **V**, välj **Preview Stage** och starta filmen. Kontrollera att filmen fyller duken under hela rörelsen. Jämför samma bildruta i Player och efter export till PNG och SVG. I SVG bäddas lager som behöver perspektiv in som PNG i scenens upplösning.
4. Välj **Inspector → Sprite appearance → Reset corners**. Kontrollera att vinkeln, speglingen, Cast och Score är oförändrade. Ångra, gör om och öppna projektet på nytt.
5. Lägg en PNG med Matte ovanpå en knapp. Upprepa hörnprovet och klicka genom ett hål i bilden. Prova också en färgad yta. I `frontend/tests/studio-e2e/matte.spec.ts` görs det med en kvarts varvs rotation i både Studio och fristående Player.

## Måla en öppning i en sprite

1. Lägg en färgad PNG över en knapp. Skapa en annan PNG i Cast med **New bitmap in Paint**. Måla svarta, grå, vita och helt genomskinliga fält. Låt masken ligga kvar i Cast.
2. Markera bilden på Stage. Välj **Inspector → Sprite appearance → Ink → Mask**. Kontrollera förslaget i **Mask image**. Välj en annan PNG, ångra och gör om. Flytta medlemmen i Cast och öppna projektet på nytt. Samma mask ska vara vald.
3. Klicka på penseln vid masken och ändra en öppning i Paint. Spara. Prova **Preview Stage** och fristående Player. Vitt och helt genomskinligt släpper igenom klick. Grått blandar bilderna och fångar klick så länge resultatet har alfa över noll. Svart bevarar originalets alfa, även på vita detaljer. Jämför samma bildruta i PNG och SVG.
4. Välj **Background Transparent** och ange en färg i originalet. Endast exakta träffar på färgen ska försvinna. Med **Not Copy** blir RGB-värdet (220, 68, 32) i stället (35, 187, 223). Välj **Blend**, sänk **Opacity** och byt till **Copy**. Värdet ska ligga kvar. Ingen av dessa ändringar skriver över bilden i Cast.

### Färgsätt flera sprites med samma bild

1. Skapa en PNG i Paint med färgen `#cc6633`. Placera den fyra gånger på Stage. Välj **Inspector → Sprite appearance → Ink → Darken** på den första. Svart förgrund och vit bakgrund ger originalet.
2. Ange `#331122` i **Foreground** och `#99cc66` i **Background**. Den första spriten ska visa RGB (133, 92, 48). Välj **Lighten** med samma färger på den andra. Den ska visa (255, 150, 207). Bakomliggande lager påverkar varken Lighten eller Darken. Jämför med **Lightest** och **Darkest** över ett färgat lager.
3. Byt mellan de två lägena och kontrollera att färgerna följer med. Klicka på **Reset ink colors** och ångra. Kontrollera båda fälten.
4. Skapa en röd PNG (`#ff0000`) i Cast. Välj den som **Mask image** för de två sista placeringarna. Kryssa i **Tint with mask colors** på den tredje. Före blandning med bakgrunden blir dess pixel (204, 0, 0, 201) och den fjärdes (204, 102, 51, 201). Klickytan är densamma. Prova även grått, svart och vitt.
5. Spara, öppna på nytt och jämför med PNG, SVG och Player. Byt mask i en Film Loop. Originalet i Cast ska vara oförändrat.

### Ink i Director och Studio

Numren följer *Director MX Lingo Dictionary*, s. 312–313, uppslagsordet `ink`. De används här för jämförelsen. Studio lagrar [namngivna effekter](STUDIO_DEV_CONTRACT.md#sprite-ink) och läser också tidigare projekt med `matte`.

| Nummer i Director | Ink | Motsvarighet i Studio |
| --- | --- | --- |
| 0 | Copy | Standardläge. Bildens egen alfa och spritens opacitet gäller. |
| 4 | Not Copy | Invertera RGB i PNG och bevara alfa. Träffytan är hela placeringen. |
| 8 | Matte | Formens kontur eller PNG utan helt vita och genomskinliga pixlar. Även inneslutna vita ytor blir hål. |
| 9 | Mask | Separat PNG i Cast. Ljusstyrka och alfa styr täckningen. **Tint with mask colors** ger även ett färgfilter. |
| 32 | Blend | Använd den befintliga opaciteten per placering. Även Copy respekterar opaciteten. |
| 36 | Background Transparent | Ta bort en exakt RGB-färg i PNG före toning. |
| 1, 2, 3 | Transparent, Reverse, Ghost | Beräkna AND, XOR med inverterad källa respektive OR med inverterad källa per färgkanal. |
| 5, 6, 7 | Not Transparent, Not Reverse, Not Ghost | Invertera först källan och välj sedan motsvarande läge ovan. |
| 33, 34, 35, 38 | Add Pin, Add, Subtract Pin, Subtract | Addera källan till bakgrunden eller dra av källan från den. Pin stannar vid 0 och 255. De andra två räknar modulo 256. |
| 37, 39 | Lightest, Darkest | Välj största eller minsta värde per färgkanal. |
| 40, 41 | Lighten, Darken | Välj förgrund och bakgrund per sprite. Färgerna påverkar originalets RGB före eventuell toning. |

[Using Director MX 2004, s. 79](https://www.easymanua.ls/macromedia/director-mx-2004-using-director/manual?p=79) och [s. 80](https://www.easymanua.ls/macromedia/director-mx-2004-using-director/manual?p=80) beskriver färglägena. [Columbias kursblad](https://www.columbia.edu/itc/visualarts/r4110/s2001/handouts/02_07_Ink_Effects.pdf) beskriver hur svart och vitt fungerar i Ghost. RGB-formlerna för de logiska lägena, Lighten, Darken och färgmasker är Studios tolkning. Vi har ännu ingen pixeljämförelse med en installation av Director.

**Kontrollera överlappningen.** Lägg en PNG med färgen `#cc6633` över `#b555f0`. Add ger (129, 187, 35) medan Add Pin ger (255, 187, 255). Subtract ger (233, 239, 189) och Subtract Pin ger (0, 0, 189). Halvera förgrundens alfa och kontrollera att bakgrunden syns delvis. Provet i `frontend/tests/studio-e2e/ink.spec.ts` läser pixlar i skärmbilder från Studio och offline-Player och i exporterad PNG och SVG. Det täcker samtliga tolv lägen som läser bakgrunden. I en Film Loop är gruppens egna lager bakgrund. I en SVG-export blir de berörda lagren inbäddade PNG-bilder.

[Using Director MX 2004, s. 78](https://www.easymanua.ls/macromedia/director-mx-2004-using-director/manual?p=78) beskriver masken i nästa Cast-position och hur en 32-bitars färgmask kan tona motivet. Studio föreslår nästa kompatibla bild och använder ljusstyrka och alfa för täckningen. Färgtoning är ett aktivt val per sprite så att befintliga projekt ser likadana ut när de öppnas.

### Lämna rörelsespår med Trails

1. Öppna **New diagram → Studio examples → Light trails**. Välj **Window → Layout sets → Animation → Apply layout** för att ge Stage mer plats.
2. Spela upp scenen. **Aurora** och **Ember** lämnar var sitt färgskiftande spår. Flytta **Light pen** till rutnätet. **Eraser** rensar avtryck inom sin gamla och nya yta när den flyttas.
3. Vid bildruta 360 väntar Score på signalen `finish`. Flytta pennan medan Score väntar. Pausa och exportera Stage till PNG och SVG. Kontrollera att tidigare avtryck finns kvar och att bara själva pennan går att dra.
4. Välj **Verify replay**. Förhandsvisa en enskild bildruta och återgå till livevyn. Teckningen ska finnas kvar. Prova samma rörelser i fristående Player. **Stop run** och återställning rensar spåren.
5. Markera **Aurora** och avmarkera **Inspector → Sprite appearance → Trails**. Spela upp igen. Nu lämnar endast Ember ett spår på urtavlan.

[Director MX 2004 Scripting Reference, s. 1056](https://eclass.hmu.gr/modules/document/file.php/TP194/drmx2004_scripting_ref.pdf#page=1056) beskriver hur sprites och övergångar raderar spår. Studio använder hela den transformerade fyrhörningen när en annan sprite ritar om en yta. Hopp inom samma scen bevarar avtrycken utan att lägga till mellanlägen. Ett scenbyte eller en övergång rensar historiken. Varje körning behåller de senaste 4 096 avtrycken och raderingarna tillsammans. Separata videobilder stöds inte som avtryck. För en Film Loop gäller inställningen hela placeringen. Se [kontraktet för Trails](STUDIO_DEV_CONTRACT.md#sprite-trails).

## Guidad förklaring med Explain

Öppna **Explain** i Studio och skapa ett steg med **Add step**. Ge steget en titel och instruktion och välj vilka noder och länkar som ska framhävas. Du kan spara ett utsnitt från Charts. Ett Stage-steg kan ha enbart en Score-markör. Välj **Continue current run** för att gå till markören i den befintliga körningen, eller **Reset to scenario** för att starta en ny körning. Vid omstart kan du välja modellvariant och **Physics scenario** var för sig. Välj en sparad fysikvariant, **All bodies** eller **Use playback selection**. **Pause for experiment** pausar vid stegets inträde.

Välj bland projektets sparade Explore-reglage i steginställningarna. I förhandsvisningen kan du prova de valda reglagen i samma körning och fortsätta förklaringen när experimentet är klart. När du exporterar en Player-delning väljer du också vilka reglage som får följa med. Granskningen visar vilka som blir tillgängliga på varje steg.

Öppna ett sparat steg med **Preview saved step**. Gå framåt, bakåt eller hoppa till ett namngivet steg i spelaren. Ett steg med diagramobjekt eller sparat utsnitt visar Charts. Ett rent Stage-steg visar Stage. Om ytan var stängd öppnas den tillfälligt. När du stänger Explain återkommer arbetsytans layout. Ett steg som fortsätter samma körning bevarar modellens värden även vid ett bakåtsteg. **Restart Explain** går till första steget och återställer körningen. Spelaren visar aktuell Score-bildruta och, när en modell körs, scenario och värden för valda objekt.

I Cast kan du söka efter en medlem eller ett Behavior, filtrera efter typ, ändra sorteringen och växla till en kompakt lista.

## Återanvänd Cast i ett annat projekt

1. Öppna **Collections** i Cast och välj **Save selection**. Ge samlingen ett namn och markera till exempel en bild, en form och en Behavior-definition. Välj **Save collection** för att spara urvalet i den krypterade arbetsytan.
2. Öppna ett annat Studio-projekt i samma arbetsyta. Välj **Collections → Import from collection** och välj samlingen. Klicka på en rad för att granska innehåll, källversion och sparade referenser. Markera de medlemmar och definitioner som du vill kopiera.
3. Välj motsvarande sparad markör i målprojektet för varje vald knapp. **References to review** visar vilka Behavior-parametrar du behöver kontrollera när du fäster definitionen. Ett ID i ett händelsevillkor kan till exempel avse en kollisionsform eller en Score-scen. **Missing in destination** visas när målprojektet saknar detta ID. Välj **Import selected**. Uppdatera ID:n som står direkt i källan i Code innan du godkänner och aktiverar kopian. Ett namn som redan används får ett suffix.

4. Placera en kopierad medlem på Stage och fäst en kopierad Behavior. Granska den sparade källan i målprojektet genom **Review saved source** och **Allow saved source**. **Undo** efter importen återställer hela importsteget. Målprojektets JSON-export innehåller de kopierade originalbyten och definitionerna.

Om en vald markör flyttas, döps om eller tas bort medan dialogen är öppen väljer du målet på nytt. Om namn eller referenser ändras medan importen pågår kan du granska den uppdaterade förhandsvisningen och sedan välja **Import selected** igen.

## Dela en körning i den fristående Playern

Öppna **Window → Export Player package** i Studio. Välj vilka Score-scener, Explain-steg och Explore-reglage som ska delas. Tryck **Review package** för att granska den sparade revisionen, beroenden, skript och körinställningar. **Open audience preview** öppnar den riktiga Playern i en egen flik. **Download Player package** sparar samma ZIP som du just har förhandsvisat.

Öppna ZIP-filen från en Player med samma runtime, eller publicera den uppackade katalogen på en statisk HTTPS-adress. När paketet har lästs in fungerar uppspelningen utan nätåtkomst. Mottagaren granskar och godkänner medföljande Behavior-källor i sin egen session. [Player lokalt](http://127.0.0.1:5183/player-runtime/index.html) · [Så fungerar Player-paketet](STUDIO_PLAYER_PACKAGE.md)

## Prova vägval och köer i Explore

Välj **Explore** och **Open redundancy example** för att skapa ett lokalt exempeldiagram. Tryck **Play** i Explore. Låt båda vägarna vara öppna tills **Last route** visar **Primary route** i Charts och Stage. Stäng primärvägen och följ nästa trafik till **Reserve route**. Stäng även reservvägen och följ **Failed deliveries**. Öppna reservvägen för att återuppta leveranserna. Trafik som redan har lämnat routern fortsätter längs sitt valda spår. Demot använder ett abstrakt flöde med prioriterat vägval och en ankomst per sekund vid start.

Välj **Open queue example** för att prova bemanning och inflöde. Spela med **1 worker** tills kön börjar växa. Välj **3 workers** och följ **Waiting** och **In service** i båda vyerna. Du kan ändra **Offered load** med skjutreglaget eller genom att skriva ett värde och trycka **Apply Offered load**. **Reset** återställer körningens startvärden och tömmer historiken. **Recent Explore changes** visar tillämpade ändringar och deras tid.

Pausa körningen och välj **Verify replay** i Explore. Studio återskapar körningen med samma startvärden och indata och jämför tillståndet vid den aktuella tiden. När tiden visas som verifierad kan du fortsätta från samma läge med **Play**. Det fungerar även i redundansexemplet som saknar Score-scener.

Öppna **Edit Explore controls** för att välja en modellanslutning, ett inflöde eller kapaciteten hos en arbetsnod. Ange publikens etikett, hjälptext, enhet och tillåtna värden. Av/på gäller anslutningar. Välj intervall eller namngivna alternativ för inflöde och kapacitet. Stoppa körningen innan du redigerar sparade reglage. Ändringar som publiken gör under körning lämnar projektets sparade startvärden kvar.

## 1. Från skiss till Normaldag och Rusning

1. Importera köexemplet. Öppna **Cast**, välj **Add image** och lägg till kassaskissen. Välj **Place on Stage** för att visa skissen genom hela presentationen och markera **Lock geometry** i Inspector. Välj **Fit Stage** om skissen hamnar utanför vyn. [Köexemplet](../frontend/tests/fixtures/studio/queue-score.json) · [Kassaskissen](../frontend/src/studio/template-fixtures/checkout-whiteboard.png)
2. Välj noden **Work** i Charts. Använd **Add next** och **Insert work step** för att lägga in en ansluten arbetsnod. Upprepa från den nya noden. Öppna **Assumptions** och ge de två nya noderna namnen **Checkout** och **Receipt**. Ange behandlingstiderna `0.003` respektive `0.002` minuter. Sätt **Source start (minutes)** till `0.05` på **Arrivals** och byt namn på **Revenue** till **Exit**.
3. I **Assumptions** väljer du den ursprungliga noden **Work** och klickar på **Delete process node**. Öppna **connections** och koppla **Arrivals** till **Checkout**. Sätt **Travel time** till `0` på **Checkout → Receipt** och **Receipt → Exit** så att hela flödet hinner köra inom åtta sekunder. Välj **Apply assumptions**. Den färdiga kedjan ska vara **Arrivals → Checkout → Receipt → Exit**.
4. Välj **Workspace fullscreen** vid behov och använd **Fit view** i Charts för att se hela kedjan. Välj **Play** i panelen **Score** och tryck **Hold Score** när **Normalday** visas på Stage. Över 20 väntande flyttar signalen Score till **Rush**, där kön och simuleringstiden fortsätter förändras medan Score hålls stilla. Följ arbetsnodernas kömått i Charts. Under 10 väntande flyttar styrspåret tillbaka till **Normalday**. Både **Checkout** och **Receipt** visar 24 slutförda arbetsenheter när körningen är klar.
5. Under en ny körning kan du välja **Pause**, förhandsvisa en annan frame med **Preview** och återgå med **Return to live Score**. Den pausade simuleringsklockan och kölängden ska vara desamma som före förhandsvisningen.
6. Förhandsvisa bildrutan igen och välj **Start from preview**. Välj ett **Model scenario** och, om projektet har fysik, ett **Physics scenario**. **Start new run** startar simuleringsklockan vid noll och Score på den bekräftade bildrutan. **Reset** återgår till samma bildruta med de valda startvärdena.

Importera kön med Behaviors för att se en faktisk reservkassa. De två sprites som heter **Checkout staff A** och **Checkout staff B** delar samma definition och använder egna opacitetsvärden. Välj en av dem och välj **Checkout staff opacity** i listan **Saved Behavior** i Inspector. Öppna **Code** via **Window**, sätt **Frame for code** till 60 och välj **Present the rush** i motsvarande lista. Använd **Review saved source** och **Allow saved source** för båda. [Kön med Behaviors](../frontend/tests/fixtures/studio/queue-behaviors.json)

Öppna **Model Behaviors** i Score. Granska och godkänn **Watch checkout queue** och **Open reserve checkout**, markera **Run saved model Behaviors** och välj **Work** i **Close reserve below the return threshold**. Spåret **Model reserve trace** visar att den andra kassan öppnar, slutför den pågående kunden och stänger. **Behavior trace** visar frame-koden och varje sprites egna rader och kodpositioner. Följ kön och arbetsnodernas kapacitet i Charts för att hitta flaskhalsen.

## 2. Nedräkning i Stage-helskärm

1. Välj **Countdown** bland **Studio examples** i **New diagram**. Du kan också importera nedräkningsfilen. [Nedräkning](../frontend/src/studio/template-fixtures/countdown.json)
2. Klicka eller dra i tidslinjalen i Score. **Score zoom** ändrar tidslinjens skala. Det går också att välja en frame under **Preview frame** och trycka **Preview**. Rutan ändrar position, storlek, färg och opacitet längs de sparade nyckelbilderna. Välj **Stage fullscreen** i Stage-rubriken och använd **Exit fullscreen** eller Escape för att återställa fokus.
3. Välj spannet för **Countdown card** i Score. Varje sparad egenskap har en egen rad. Välj positionsnyckeln vid bildruta 24 för att ändra dess värde, **Frame offset** eller **Easing to next keyframe**. Linjalen visar scenens bildrutor. **Frame offset** räknas från spannets början. Dra nyckeln till en ledig bildruta eller fokusera den och använd vänster eller höger piltangent. Skift flyttar tio bildrutor i taget. Ett drag sparar en ändring som går att ångra.
4. Flytta spelhuvudet till bildruta 40 i samma spann. Välj **Rotation** under **Score keyframe property** och välj **Add keyframe at frame 40**. Ange rotationen i radianer och välj **Add keyframe**. Om egenskapen redan har en nyckelbild på spelhuvudet öppnar **Edit keyframe at frame 40** den befintliga nyckeln.
5. Välj **Edit Stage keyframes** i Stage-rubriken för att redigera en egenskap vid spelhuvudet direkt från Stage. Välj **Record position on Stage** när körningen är pausad eller stoppad och dra kortet till ett nytt läge. När du släpper sparas en positionsnyckel på bildrutan. Finns en nyckel när draget börjar uppdateras den. Om en ny nyckel hinner sparas på samma bildruta kan du granska den och dra på nytt. Avsluta med **Done**. I den vanliga Stage-redigeringen flyttar ett drag kortets grundposition.
6. Återgå till Score, tryck **Play** och sedan **Pause**. Siffran följer Score-klockan. **Reset** återställer den fångade körningen. Starta en ny körning för att spela med de sparade nycklarna. Prova **Animate keyframes** i köexemplet. Växlingen styr vad som renderas på Stage. Samma seed och indata ger samma modellvärden.

Lägg två objekt så att de överlappar på Stage. Välj en sprite och öppna **Stage layer order** i Inspector. **Bring forward** och **Send backward** flyttar ett lager i taget. **Bring to front** och **Send to back** flyttar hela vägen. Förhandsvisning, SVG, PNG och nya Player-paket använder den sparade lagerordningen. Ändringen går att ångra utan att Score-spannen påverkas.

Välj **Scene to edit** för att redigera en scen oberoende av körningen, eller **Follow playhead** för att följa den scen som visas. Under **Scene settings** kan du byta namn, ändra längd, flytta scenen i ordningen eller ta bort den. Markörer, cues och frame-Behaviors ligger på egna spår. Välj en punkt i kodspåret för att öppna motsvarande bildruta i Code.

Flytta spelhuvudet till önskad bildruta och använd lägg till-knappen på **Markers** eller **Cues**. Välj en befintlig punkt i spåret för att förhandsvisa bildrutan och öppna redigeraren. Där kan du spara eller ta bort punkten. Om andra objekt använder en markör behöver du ändra eller ta bort deras referenser innan du tar bort markören.

Dra en markör eller cue längs spåret för att flytta den. Med punkten fokuserad flyttar vänster och höger piltangent en bildruta i taget. Håll Skift för att flytta tio. Ett drag eller ett tangenttryck går att ångra i ett steg. Starta en ny körning för att spela upp ändringen.

## 3. Bygg kövarianten via MCP

Starta den lokala bryggan för samma webbläsarflik, lås upp och ge **Read + write** i Settings. Exemplet skapar scen, kanaler, Cast och sprites, markörer, nyckelbilder, Behavior och en fysisk kropp i ett ordnat skrivkommando. [Exakta anrop för REST och MCP](STUDIO_DEV_MCP.md)

Öppna diagrammet i Studio, välj en av de skapade spritesen och ändra ett värde i Inspector. Ångra, spara och öppna igen. Granska de sparade källorna lokalt före Play. Läs `activeRunId` från Studio-projektionen för att jämföra UI-körningen med en ny MCP-körning vid samma revision, seed och indata. Följ spåren för Score, kroppar och modellhändelser.

## 4. Rita och studsa en boll

Öppna **Window → Physics examples → Open bouncing ball example** för ett redigerbart boll- och golvexempel. Välj **Ball** i Stage och öppna **Sprite Behaviors** i Inspector. Välj **Floor contact**, granska källan och välj **Allow saved source**. När du spelar väntar Score på bollens första golvkontakt. Bollen byter färg och **Physics values** visar **Hits 1** när Score går vidare. **Reset** återställer körningens läge, räknare och väntvillkor.

Skapa en kopia av **Mass and impulse** från **Studio examples** eller välj **Open mass and impulse example** från samma Window-meny. Granska den gemensamma **Same impulse**-källan från en av bollarna och spela. Båda får en impuls på 4 N·s åt höger. **Physics values** visar 4,00 m/s för 1 kg och 1,00 m/s för 4 kg. Modellen använder noll gravitation och dämpning och placerar bollarna på olika höjd. Två dynamiska bollar kan också provas med **Apply impulse** i Inspector, där värdet anges i N·s.

I **Physics** kan du välja kropps- och kollidertyp oberoende av hur sprite-objektet ser ut. Använd **Moving platform** för en styrd plattform och **Show collider** för att se geometrin på Stage. **Set velocity** styr en kinematisk kropp. **Apply force** ger kraft under ett simuleringssteg. Under pågående körning i Build kan du dra en dynamisk sprite och släppa för att ge den en impuls. Motsvarande kommandon finns i Script och genom bryggan. [Fysikkommandon](STUDIO_DEV_MCP.md#inspect-and-edit-a-physical-sprite)

Öppna **Physics world** i Inspector och välj en **Physics body**, även om kroppen saknar en sprite. Välj **Show collider** och sedan **Fit Stage** för att rama in konturen tillsammans med presentationsramen och objekten. Under en körning använder både konturen och inramningen kroppens position i körningen. Ändra startposition med **Start X (m)** och **Start Y (m)** eller vrid kroppen med **Start rotation (rad)**. **Remove saved body** kopplar loss kroppens sprites och behåller deras utseende och plats på Score. Under en pågående körning flyttas kroppen till **Current run only** i väljaren. Där kan du fortfarande visa konturen, läsa aktuella värden och skicka fysikkommandon. Nästa körning använder det sparade läget. Om en kopplad Behavior riktar ett kommando mot kroppen eller jämför en händelse med kroppens eller kollisionsformens ID, behöver du ändra referensen eller ta bort kopplingen först.

Välj en sprite och öppna **Linked physics body** i Inspector för att koppla den till en befintlig kropp. Två sprites som delar kropp har var sin sparad position och följer samma rörelse under Play. **Show collider** visar kroppens gemensamma kolliderare. **No body** kopplar loss spriten och behåller kroppen i fysikvärlden. Ändringen går att ångra.

Under uppspelning kan du hålla ned **Hold force** i Inspector med pekare eller mellanslag. Hastigheten ändras medan du håller ned reglaget. Kraften släpps när du släpper reglaget, lämnar det eller pausar körningen. **Remove body** tar bort kroppen och dess projektion från Stage vid nästa fysiksteg. Välj **Add body** för att återställa samma kropp från sparat startläge. När körningen är pausad väntar sådana kommandon tills du väljer **Play**.

Öppna **Window → Physics examples → Open add and remove body example** för att prova samma kommandon i Visual Nerve Script. Granska och godkänn **Toggle ball membership** på **Toggle ball** i Inspector. Öppna **Preview Stage** och välj **Play**. Aktivera **Toggle ball** för att ta bort bollen. Aktivera knappen igen när bollen försvunnit för att få tillbaka den på sin startposition. **Reset** återställer bollen och beteendets tillstånd. Exemplet använder noll gravitation och kan exporteras med **Include saved model Behaviors** i Player-paketet.

För att jämföra startuppsättningar kan du öppna **Mass and impulse**, välja **Inspector → Physics world → Physics scenarios** och skapa en variant som bara startar den lätta bollen. Välj den under **Score → Physics scenario**. **Reset** återställer variantens startläge. Välj **Stop run** före byte till **All bodies**. I Player-exporten styr **Start physics scenario** startvalet och **Additional physics scenarios** vilka fler varianter publiken får prova.

Ett Chrome-prov jämförde normal och gles Stage-rendering med samma kö, två dynamiska bollar, ett statiskt golv och en kinematisk plattform. Vid tick 50 fick den första bollen impulsen `(0,25, −0,50)` N·s och plattformen hastigheten `0,125 m/s` i X-led. Båda körningarna använde seed 981 och avslutades efter 240 Planck-steg vid tick 12 000. Kropparnas positioner, rotationer och hastigheter matchade exakt. Provet kontrollerade även plattformens slutläge `4,85 m` inom `1e-9 m` och sluthastigheten `0,125 m/s` inom `1e-12 m/s`.

Stage visade cirka 29 respektive 9 nya kroppslägen per verklig sekund. Båda körningarna gav 41 ordnade kontakthändelser, 173 modellhändelser och samma Score-signal från golvkontakten. Replay återskapade samma tillstånd. [Fysikens tidssteg och enheter](STUDIO_DEV_CONTRACT.md#physics-units-and-lifecycle)

1. Skapa ett tomt diagram. Öppna **Stage** och **Inspector** via **Window**. Välj cirkelikonen **Draw circle** i Stage-verktygen och dra en cirkel på Stage. Välj **Enable physics** i Inspector och sätt **Mass (kg)** till 2.5 och **Restitution (bounce)** till 0.8.
2. Välj fyrkantsikonen **Draw rectangle** och dra ett golv under bollen som är bredare än bollen. Aktivera fysik även för golvet. Cirkeln är dynamisk och rektangeln statisk. Ritverktyget förblir aktivt efter varje figur. Med fokus på Stage väljer **U** den senast använda formen och **Shift+U** växlar form. Tryck **V** eller **Escape** för att återgå till **Select and move**.
3. Öppna **Score** via **Window** och tryck **Play**. Bollen faller, kolliderar och får positiv Y-hastighet efter studsen. **Physics contacts** visar kontakten. **Hold Score** låter bollen fortsätta när Score står stilla. **Pause** fryser position och hastighet. **Reset** återställer läge, hastighet och kontaktspår.
4. Välj **Stop run** före nästa redigering. Sätt bollens restitution till 0 och massan till 1 och starta om. Jämför studsen. Öppna sedan diagrammet igen och kontrollera att fysikvärdena sparats.

För att prova ett kontaktbehavior, välj cirkeln och öppna **Sprite Behaviors** i Inspector. Skapa en Behavior med **New Behavior**, spara och granska källan, välj **Allow saved source** och **Attach Behavior**. Följ bollens opacitet och kodpositionen i **Behavior trace**.

```text
property hits as number = 0
on spriteContact
  set hits to hits + 1
  set opacity of sprite to 60 + hits
end
```

## Kontroller inför beslut

Det lokala Chrome-provet körs med `npm exec playwright test -- -c playwright.studio.config.ts` från `frontend`. Installera Chromium för Playwright eller sätt `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` till en lokal Chrome-binär. Demosviten använder disponibla krypterade workspaces. För att inkludera REST- och MCP-provet, kör bryggan lokalt med `--bridge --dev --allowed-origin http://127.0.0.1:5183` och sätt `VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL` till bryggans HTTP-adress.

CI kör `./scripts/test-studio-browser.sh` efter bygget. Kommandot startar en egen Studio-server och en Go-brygga på loopback och testar körstart, replay, Cast-import, paneler och valvlivscykeln. Kör samma kommando lokalt efter `./build.sh`. Portarna kan väljas med `VISUAL_NERVE_STUDIO_TEST_PORT` och `VISUAL_NERVE_STUDIO_TEST_BRIDGE_PORT`.

| Kontroll | Observerat i dev |
| --- | --- |
| Skiss, processteg och kö | En låst originalbild och två nya körbara steg med sparade kopplingar. Båda steg slutförde 24 ärenden. Score stod kvar på frame 30 medan kön sjönk, och simuleringen avslutades vid 8,000 sekunder. |
| Äldre projekt, Cast och layout | Ett bildoriginal återanvändes i flera sprites. Byte och ångra bevarade identiteterna. Chrome återställde spara/öppna, panelsättning, markering och fokus efter omladdning och helskärm. Vanlig nodredigering fungerade med Score stängt. |
| Behaviors och nyckelbilder | Samma Behavior gav olika opaciteter för två sprites. Frame- och reservspår gick att spela om i samma ordning. Felaktiga driveranspråk och en signalstorm stoppades och spårades. Nedräkningen återgav position, skala, färg och opacitet vid förhandsvisning och paus. |
| REST och MCP | En riktig Go-brygga körde mot Chrome med krypterad lagring. Samma kvitto kunde hämtas via REST efter MCP-skrivning. Gammal revision och ogiltig batch avvisades. Hela batchen gick att ångra och göra om. UI- och MCP-körningen gav samma kö-, Score-, Behavior- och fysikresultat för samma underlag. Byte till Read only stoppade den fjärrstartade körningen. |
| Ritad fysik | Chrome visade fall, positiv Y-hastighet efter kontakt, ändrad opacitet från kontaktbehavior och ett nollställt kroppstillstånd efter Reset. Riktade tester jämförde massa, restitution och resultat vid 15, 30, 60 och 120 renderade bilder per sekund. |

En oberoende granskare hittade flaskhalsen på noden **Work** i det färdiga köexemplet. Noden visade **Congested**, kapacitet 1, fullt utnyttjande och 23 väntande. När Score höll frame 30 sjönk kön till 18. I den dåvarande layouten behövdes **Fit view** för att se hela kedjan vid 1440 × 900.

Studio i denna sprint stöder dynamiska cirklar, statiska rektanglar och kontaktstart. Position och storlek för fysiksprites ägs av kroppen. Behaviors kräver granskning per källa. Körningar och spår finns i den aktiva webbläsarens minne. Utökade kroppstyper, fler kontakthändelser, delningsflöden och arkiverad Studio-replay tillhör senare etapper. [Modell- och klockkontrakt](STUDIO_DEV_CONTRACT.md)

Sprintbeslutet dokumenteras i Linear efter genomgång av demorna. [CAR-320](https://linear.app/caripson/issue/CAR-320)
