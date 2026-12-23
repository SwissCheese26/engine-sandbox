// Changelog (#50): the one source for CHANGELOG.md (scripts/changelog.ts) and the "Was ist neu" dialog in the
// main menu. Newest day first, written for players (German, short, concrete). Every user-facing PR adds its line
// here and regenerates CHANGELOG.md with `bun scripts/changelog.ts`.

export type ChangeKind = "neu" | "geändert" | "behoben";

export interface ChangeItem {
  kind: ChangeKind;
  text: string;
  /** Issue and PR numbers (GitHub links them the same way). */
  refs: number[];
}

export interface ChangelogEntry {
  /** Merge day in Europe/Berlin, YYYY-MM-DD. */
  date: string;
  title: string;
  items: ChangeItem[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: "2026-12-23",
    title: "Karriere: eigene Welt mit Wetter und Ortskarte, Diagnose, Startauto-Wahl, Fortschritt bleibt",
    items: [
      { kind: "behoben", text: "Sandbox und Karriere sind streng getrennt: Achsübersetzung, Gänge, Reifen, Tuning oder Antriebstausch aus der Sandbox landen nicht mehr im Karriere-Auto (der C1 fuhr 100 km/h im ersten Gang). Beide laufen parallel, keins setzt das andere zurück.", refs: [199, 200] },
      { kind: "geändert", text: "In der Karriere gibt es keine freien Regler mehr: Werkbank, Getriebe, Achsübersetzung, Vmax-Begrenzer, Reifen, Umwelt und Assistenten sind dort gesperrt. Das Auto ändern nur Teile, die du in der Werkstatt kaufst. Der Realismus ist der der Karriere.", refs: [199, 200] },
      { kind: "neu", text: "Neue Karriere: Du wählst dein Startauto aus drei alten Kisten von Onkel Heinz, dem sparsamen C1, dem Golf TDI oder dem 116i mit Heckantrieb. Jede hat eigenen Verschleiß und einen eigenen Spruch von Gerd.", refs: [199, 200] },
      { kind: "behoben", text: "Lieferaufträge: Kurz vor und hinter dem Kunden zeigt das HUD jetzt immer die Meter. Anhalten bis 75 m vor oder hinter der Tür zählt. Bisher passierte beim Halten daneben einfach nichts.", refs: [199, 200] },
      { kind: "geändert", text: "Abbrechen kostet nichts mehr: Getankte Liter sind gebucht, sobald du den Zapfhahn loslässt, und du bleibst an der Zapfsäule. Eine angefangene Fahrt zur Tankstelle oder Lieferung geht an derselben Stelle weiter, auch nach dem Neuladen. Alte Spielstände behalten Geld und Fortschritt.", refs: [199, 200] },
      { kind: "geändert", text: "Die Karriere hat eigene Spritpreise, und der Motor startet dort kalt. Spritpreis und Warmstart aus den Einstellungen gelten nur in der Sandbox. Ein kaputter Spielstand wird vor einer neuen Karriere gesichert.", refs: [199, 200] },
      { kind: "neu", text: "Die Karriere-Welt läuft von selbst: Tage und Uhrzeit vergehen, das Wetter (trocken, Regen, kalt, heiß) wechselt jeden Tag und lässt sich nicht einstellen. Nasse Straße, kalte Reifen und dünne heiße Luft wirken in der Fahrphysik. Der Hub zeigt Tag, Uhrzeit, Wetter und Temperatur.", refs: [199, 201] },
      { kind: "neu", text: "Reparaturkosten musst du erst herausfinden: Beim Fahren merkst du, was nicht stimmt, zum Beispiel eine rutschende Kupplung, fehlende Leistung, weiche Bremsen oder brummende Reifen. Ohne Diagnose hat Gerd nur Vermutungen. Die Diagnose für 40 € zeigt jeden Fehler mit Teile- und Arbeitspreis, repariert wird einzeln.", refs: [199, 201] },
      { kind: "neu", text: "Ortskarte von Heimbach: Werkstatt, Tankstelle, Autohaus, Flugplatz, Kandelpass, Höhenstraße und Sägewerk. Antippen und hinfahren: Die kurze Fahrt kostet Sprit und Zeit.", refs: [199, 201] },
      { kind: "neu", text: "Wer irgendwo hin will, fährt hin: Rennen, Lieferungen, Werkstatt, Autohaus und Feierabend liegen an ihren Orten. Bei Regen fahren auch die Gegner nass. Den genauen Verschleiß siehst du erst nach der Diagnose. Der Motor ist nur kurz nach einer Fahrt warm. Liegengeblieben? Reservekanister oder Abschleppwagen.", refs: [199, 201] },
    ],
  },
  {
    date: "2026-12-19",
    title: "Karriere: Kapitel 2–5, Bergrennen, Spritspar-Pokal, Autohaus; Verschleiß spürbar",
    items: [
      { kind: "neu", text: "Die Karriere geht weiter bis zum Saisonfinale am Alpenpass. Kapitel 2 „Die Passstraße“: Probefahrt im Autohaus und Bergrennen gegen Dennis. Kapitel 3 „Jeder Tropfen zählt“: Die Bank will 1500 €, du fährst den Spritspar-Pokal und das Verbrauchsduell. Kapitel 4 „Nightline“: Dennis' Vater will Heinz' Prüfstand kaufen, du lieferst Käse die Alm hinunter und fährst nachts Vmax gegen den 530d. Kapitel 5 „Alpenpass“: Qualifikation im Regen, Finale über die Passhöhe, Epilog. Deine Entscheidungen haben Folgen, z. B. billigere Reparaturen mit dem Prüfstand oder Heinz' letzte Reifen. Jedes Kapitel schaltet Rennen, Tuning-Stufen und neue Autos frei. Alte Spielstände laufen weiter.", refs: [42, 198] },
      { kind: "neu", text: "Neue Rennarten: Bergrennen am Alpenpass (6 km, Kehren mit Tempolimit, zu schnell = 5 Strafsekunden, nass sind die Kurven enger) und Effizienz-Challenge (6 km mit Zeitlimit, wenigste Liter pro 100 km gewinnen, Strafe fürs Überziehen).", refs: [42, 198] },
      { kind: "neu", text: "Autohaus Kemper: Gebrauchte kaufen und verkaufen, mit Probefahrt vorher. Der Händler verkauft mit Aufschlag und kauft unter Marktwert an, jedes Auto gibt es einmal.", refs: [42, 198] },
      { kind: "geändert", text: "Verschleiß wirkt jetzt in der Fahrphysik: Ein müder Motor zieht schwächer, eine verschlissene Kupplung rutscht unter Last, alte Reifen haben weniger Grip und überhitzen schneller, verschlissene Bremsen bremsen schwächer und lassen heiß nach (Fading). Reparieren hilft sofort. Neue Autos in Sandbox und Bibliothek fahren wie bisher, und mit Realismus „aus“ spielt der Zustand keine Rolle.", refs: [191, 198] },
    ],
  },
  {
    date: "2026-12-18",
    title: "E-Auto: Laden mit echter Ladekurve, Tesla-Spielchen",
    items: [
      { kind: "neu", text: "E-Autos und Plug-in-Hybride laden jetzt an der Säule statt sofort: „An die Säule …“ öffnet eine Ladesitzung mit Wallbox 11 kW, DC 50/150 kW, Supercharger V3 oder HPC 350 kW. Die Ladekurve entspricht dem echten Auto: viel Leistung bei leerem Akku, ab 80 % wird es zäh. Ein kalter Akku lädt langsam (Tipp: vorher „Akku vorheizen“), und ein 400-V-Auto bekommt an der 800-V-Säule nicht die volle Leistung. Du siehst die Kurve live, die Zeit bis 80 %, kWh und Kosten. „Vorspulen“ springt mit der echten Zeit und Energie ans Ziel. Ein Plaid braucht am V3 von 10 auf 80 % etwa 30 Minuten.", refs: [108, 197] },
      { kind: "neu", text: "In der Karriere wird die Tankstelle für E-Autos zur Ladesäule, bezahlt aus deiner Kasse.", refs: [108, 197] },
      { kind: "neu", text: "Tesla-Spielchen: Der Furz-Modus (in den Einstellungen unter Ton, Taste F) ist da. Im Drag-Modus zeigt der Tacho die „Cheetah-Stance“, bei hartem Start gibt es kurz Tempo-Streifen (abschaltbar über „Effekte“). Und im E-Tuner versteckt sich etwas, das den E-Tacho bunt macht.", refs: [108, 197] },
    ],
  },
  {
    date: "2026-12-12",
    title: "Rückwärtsgang für alle Fahrzeuge, aufgeräumte Bedienleiste auf dem Tablet, Karriere: Kapitel 1",
    items: [
      { kind: "neu", text: "Rückwärtsgang für Autos, Lkw, Busse, E-Autos und Hybride (Motorräder haben keinen). Einlegen nur im Stand: Taste R, Knopf R neben den Schaltknöpfen, beim Schaltgetriebe auch ▼ unter N, beim E-Auto und Hybrid der Wähler P R N D. Die Ganganzeige zeigt R, eine weiße R-Leuchte brennt, der Tacho zeigt das Tempo ohne Minus. E-Auto, Hybrid und Automatik fahren rückwärts höchstens 25 km/h, das Schaltgetriebe bis zum Begrenzer im R-Gang. In N rollt das Auto am Berg auch zurück. Rückwärts gefahrene Strecke zählt im Kilometerzähler und im Trip, aber nicht für 0–100 und Vmax.", refs: [126, 190] },
      { kind: "behoben", text: "Beim DSG würgt Runterschalten nach N im Stand den Motor nicht mehr ab.", refs: [126, 190] },
      { kind: "behoben", text: "Auf dem Tablet ist die Bedienleiste aufgeräumt: Zündung, Starter, Schaltknöpfe, Bremse und Gas stehen in einer Reihe an denselben Stellen wie am Handy, Prüfstand und Ton öffnest du mit „Prüfstand und Ton“. Nichts liegt mehr übereinander, und alle Knöpfe sind groß genug für den Finger.", refs: [193, 194] },
      { kind: "neu", text: "Tor 4 ist offen: die Karriere. Du erbst die Werkstatt von Onkel Heinz, seinen alten C1 mit 214 000 km und 3000 €. Gerd von nebenan hilft dir, Dennis von der Nightline-Crew lacht dich aus. In Kapitel 1 fährst du zur Tankstelle und tankst selbst (Zapfhahn halten), lieferst Ersatzteile mit Zeit- und Spritbudget aus, fährst die Freitagabend-Viertelmeile mit Startampel (Reaktion, 60 ft, ET, Trap) und forderst Dennis zum Duell, mit Wette (nie mehr als dein Geld). Wer vor Grün Gas gibt, sieht Rot und ist disqualifiziert. Preisgeld gibt es fürs Podium, dahinter höchstens das Startgeld zurück; das Duell zahlt einmal, danach geht es um die Ehre. Gewertet wird nach Index: Jedes Auto fährt gegen die Bestzeit seines eigenen Modells. Verschleiß aus der Fahrt kostet Reparatur, in der Werkstatt kaufst du Stage 1–3 mit Prüfstandslauf vorher und nachher, der Preis richtet sich nach dem Gewinn an PS. Wer pleite ist, hilft Gerd beim Sortieren, mit jedem Mal für weniger Geld. Die Karriere lässt Tank, Bordcomputer und Fahrzeug der Sandbox unangetastet.", refs: [42, 192] },
    ],
  },
  {
    date: "2026-12-11",
    title: "Eigenes Cockpit-Design aus einem Foto, E-Auto: Akku vorheizen und Drag-Modus",
    items: [
      { kind: "neu", text: "Eigenes Design aus Foto: Wähl im Cockpit unter „Design“ ein Foto oder einen Screenshot eines echten Kombiinstruments. Dein Browser liest Farben, Helligkeit und Kontrast und schätzt, ob es ein, zwei oder drei große Rundinstrumente hat. Neben dem Foto siehst du gleich die Vorschau und kannst Farben, Anzahl der Instrumente, Zeiger, Ring, Ziffern und Leuchten anpassen. Das Ergebnis ist nah am Original, aber keine Pixelkopie, und Logos werden nicht übernommen. Gespeichert wird nur das Design, nicht das Foto, und nichts verlässt dein Gerät. Eigene Designs stehen in der Auswahl, lassen sich umbenennen und löschen und haben alles, was die anderen Designs haben.", refs: [158, 188] },
      { kind: "neu", text: "E-Autos und Plug-in-Hybride haben den Knopf „Akku vorheizen“. Er heizt den Akku mit Strom aus dem Akku auf etwa 52 °C und zeigt den Fortschritt, z. B. „Vorheizen 23 → 52 °C · 40 %“. Das dauert je nach Außentemperatur 20 bis 45 Minuten und kostet ein paar Prozent Ladung. „Vorspulen“ springt sofort ans Ende und zeigt, wie viele Minuten übersprungen wurden. Ein warmer Akku liefert mehr Leistung: Im Winter zieht ein kaltes Auto spürbar schwächer los. Neuer Fahrmodus „Drag“: Plaid mit vorgeheiztem Akku und gekühlten Motoren, das bringt etwas mehr Spitzenleistung. Nach vielen Starts hintereinander wird der Akku zu heiß und die Leistung sinkt.", refs: [145, 189] },
    ],
  },
  {
    date: "2026-12-04",
    title: "Suche und Marken in den Fahrzeuglisten, Maximum wählt passende Reifen, Hybrid-Getriebe einstellbar, Zusatzinstrumente für Motor- und E-Leistung und beide Verbräuche",
    items: [
      { kind: "behoben", text: "Suche und Reiter in der Fahrzeugliste nehmen am Handy wieder die ganze Breite ein und sind gut lesbar.", refs: [183] },
      { kind: "neu", text: "Fahrzeug- und Motorlisten haben ein Suchfeld (Name, Marke, Modell, Motor) und Klassen-Tabs. Die Einträge stehen nach Marke und Modell sortiert, eigene Fahrzeuge und Motoren zuoberst. Das gilt für die Fahrzeug-Platte, den Start-Assistenten, die Motorlisten und den Antriebstausch.", refs: [153, 180] },
      { kind: "behoben", text: "Der E-Tuner wählt bei „Maximum“ den passenden Geschwindigkeitsindex der Reifen, über 300 km/h (Y). Stellst du Vmax von Hand über die Reifenfreigabe, kommt ein Hinweis mit Knopf für den passenden Index.", refs: [150, 180] },
      { kind: "behoben", text: "Plug-in-Hybride mit Schaltgetriebe fahren mit ihrem echten Getriebe, und es lässt sich wie beim Verbrenner einstellen: Getriebeart (Automatik oder DSG), Gangzahl, Übersetzungen und Achse. BMW 330e mit 8-Gang-Automatik (ZF 8HP), VW Golf GTE mit 6-Gang-DSG, Porsche 918 mit 7-Gang-PDK, Ferrari SF90 mit 8-Gang-Doppelkupplung. Vorher war nur ein Gang wählbar. Prius und Yaris zeigen ehrlich ihr eCVT ohne Gänge.", refs: [179, 181] },
      { kind: "neu", text: "Neue Zusatzinstrumente in jedem Cockpit-Design: Motorleistung, E-Leistung (beim Rekuperieren negativ), Verbrauch Kraftstoff und Verbrauch Strom, in PS oder kW und l/100 km oder mpg wie eingestellt. Verbrenner bekommen Motorleistung und Kraftstoff, E-Autos E-Leistung und Strom, Hybride alle vier. Die Prüfzelle zeigt beide Verbräuche momentan und als Durchschnitt.", refs: [179, 181] },
      { kind: "behoben", text: "Am Handy scrollt die Seite nicht mehr von selbst, wenn der Hinweis „nur im Stand änderbar“ bei der Umwelt oder eine Warnlampe erscheint.", refs: [179, 181] },
    ],
  },
  {
    date: "2026-11-29",
    title: "Neues Auto aus dem Hauptmenü startet frisch, Leistungskurve für E-Auto und Hybrid, Getriebe in der Werkbank, Cockpit am Handy, Vmax-Begrenzer für jeden Antrieb, EV-Modus rein elektrisch",
    items: [
      { kind: "behoben", text: "Der Vmax-Begrenzer ist für Verbrenner und Hybrid jetzt ein Regler in der Fahrzeug-Platte. Er reicht bis zu dem Tempo, das Motordrehzahl und Übersetzung erlauben (höchstens 500 km/h); am rechten Anschlag steht „aus“, wie beim E-Auto. Beim Hybrid endete er vorher im E-Tuner an der Drehzahl des E-Motors, bei 330e, Golf GTE, 918 und SF90 schon bei 100 km/h. Ein getunter Hybrid fährt in „Nur Verbrenner“ wieder seine volle Vmax, und der Werksbegrenzer bleibt nach dem Tuning erhalten. Die Zusammenfassung zeigt, was die Vmax begrenzt: Begrenzer, Motordrehzahl oder Luftwiderstand.", refs: [174, 177] },
      { kind: "behoben", text: "Ein Hybrid, dem der E-Tuner zusätzliche Achsmotoren gegeben hat, fährt mit dem Verbrenner nicht mehr unrealistisch schnell (ein getunter 330e kam in „Nur Verbrenner“ auf fast 300 km/h).", refs: [174, 177] },
      { kind: "geändert", text: "Hybrid-Betriebsart EV: Der Motor bleibt aus, auch bei Vollgas und Kickdown. Das Auto fährt rein elektrisch bis zur elektrischen Höchstgeschwindigkeit. Erst wenn der Akku leer ist, wechselt es von selbst auf Hybrid und meldet „Akku leer – Hybridmodus“.", refs: [176, 177] },
      { kind: "behoben", text: "Am Handy scrollt die Seite beim Fahren nicht mehr von selbst. Hinweise wie „Abgeregelt“ oder „Räder drehen durch“ und die Beschriftungen der kleinen Instrumente im Cockpit halten ihren Platz, statt die Seite zu verschieben.", refs: [175, 177] },
      { kind: "behoben", text: "Jede Wahl im Start-Assistenten außer „Weiter wie zuletzt“ startet jetzt eine neue Sandbox: das gewählte Fahrzeug, der Antrieb und die Strecke, Tempo und Position bei null, Trip A zurückgesetzt. Vorher blieb manchmal das alte Auto stehen und rollte weiter. Einstellungen je Fahrzeug (Tuning, E-Tuner, Antrieb, Tank) bleiben gespeichert. „Weiter wie zuletzt“ macht wie bisher dort weiter, wo du aufgehört hast.", refs: [156, 171] },
      { kind: "behoben", text: "Der Linienschreiber mit der Leistungs- und Drehmomentkurve ist bei E-Autos und Hybriden wieder da, in der Prüfzelle und im Cockpit. Beim E-Auto zeigt der Messbogen die Volllastkurve der E-Motoren, beim Hybrid die des Verbrennungsmotors, jeweils mit der Spitzenleistung in PS.", refs: [168, 171] },
      { kind: "behoben", text: "Das Getriebe ist leichter zu finden: Die Werkbank hat für Verbrenner und Hybride die Platte „Getriebe & Vmax“, „Zum Getriebe“ führt zu Getriebeart, Achsübersetzung, Ölkühler, Gängen und Zugkraftdiagramm. Bei Hybriden war der Getriebe-Bereich vorher ganz ausgeblendet.", refs: [169, 171] },
      { kind: "geändert", text: "Die Blitz-Symbole sind weg. E-Autos stehen in den Listen unter „Elektro“, im Assistenten mit dem Hinweis „Elektro“.", refs: [170, 171] },
      { kind: "behoben", text: "Der Tacho ist in jedem Cockpit-Design so hell wie der Drehzahlmesser. Auf dem Motorprüfstand war er gedimmt; dort steht er jetzt bei 0, das Mitteldisplay zeigt „Motorprüfstand: kein Tempo“.", refs: [172, 173] },
      { kind: "behoben", text: "Das Design E-Tacho nutzt am Handy die ganze Breite und zeigt das Tempo, auch mit Verbrenner. Vorher stand alles in der linken Hälfte und unten wurde eine Box abgeschnitten. Bei der Sportlimousine passt die Reichweite unter der Tankanzeige wieder in die Breite.", refs: [172, 173] },
    ],
  },
  {
    date: "2026-11-28",
    title: "Hybridantrieb, jeder Antrieb in jedes Fahrzeug, gleicher Aufbau für Verbrenner und E-Auto, Fahrzeugwahl aus dem Hauptmenü greift wieder",
    items: [
      { kind: "neu", text: "Hybridautos: Toyota Prius (4. Gen. und 5. Gen. Plug-in), Yaris Hybrid, BMW 330e, VW Golf GTE, Porsche 918 Spyder und Ferrari SF90 Stradale. Sie fahren elektrisch an, der Motor springt bei Bedarf mit kurzer Verzögerung an, gibt mit dem E-Motor zusammen Boost, lädt den Akku nebenbei und geht im Stand aus. Beim Bremsen lädt zuerst der E-Motor, die Bremse nimmt nur den Rest. In der Bedienleiste wählst du an der Stelle der Fahrmodi Hybrid, EV, Sport oder Laden. Jedes Cockpit-Design und die Prüfzelle zeigen den Energiefluss (Motor → Räder, Akku ↔ E-Motor), Tank, Akku und die EV-Leuchte. Plug-ins lädst du mit „Laden auf …“. Unter „Antrieb“ gibt es die Hybridantriebe für jedes Fahrzeug, dazu einen 48-V-Mildhybrid und einen Range Extender mit dem eigenen Motor.", refs: [157, 163] },
      { kind: "neu", text: "Antriebstausch: In der Fahrzeug-Platte wählst du unter „Antrieb“ jeden Motor aus der Bibliothek, deine eigenen Motoren aus dem Engine Builder oder einen Elektroantrieb (ab Werk oder wie im E-Tuner eingestellt), auch im Assistenten unter „Neues erstellen“. So fährt der Citaro mit dem Tesla-Antrieb, das Model S mit dem V8 der Corvette oder ein Motorrad elektrisch. Die Masse wird neu berechnet (Motor, Getriebe und Tank oder Motoren und Akku), die Übersetzung passt sich an die neue Drehzahl und den Reifen an, und das Cockpit schaltet selbst um (Drehzahl oder kW, Tank oder Akku, Zündung oder Ready). Die Wahl bleibt je Fahrzeug gespeichert, „Auf Werkszustand“ bringt den Werksantrieb zurück.", refs: [154, 160] },
      { kind: "geändert", text: "Verbrenner und E-Auto sind jetzt gleich aufgebaut. In der Bedienleiste sitzt Ready an der Stelle von Zündung und Starter, P N D an der Stelle von ▲ Gang ▼, nichts verrutscht mehr beim Wechsel. P N D folgt der Einstellung „Schaltknöpfe in der Bedienleiste“ (am PC mit „Immer“) und lässt sich wie die Gänge mit Q und E schalten. Die Rundinstrumente der Prüfzelle stehen in derselben Reihenfolge (Drehzahl, Drehmoment, Leistung), ebenso die Werte darunter. Die Werkbank hat dieselbe Plattenfolge und am Ende für beide dieselbe „Zusammenfassung“ (Leistung, Drehmoment, Vmax, 0–100, Reichweite, Masse, begrenzt durch) mit „Maximum“ und „Auf Werkszustand“.", refs: [154, 160] },
      { kind: "behoben", text: "Wenn du während der Fahrt ins Hauptmenü gehst und dort ein anderes Fahrzeug wählst, wird es jetzt geladen, samt Motor und Strecke. Vorher blieb das alte Auto stehen.", refs: [156, 161] },
      { kind: "behoben", text: "Hybridautos zeigen den Verbrauch jetzt in l/100 km (oder km/l bzw. mpg) statt in kWh/100 km, im Durchschnitt und auf der Anzeige, in jedem Cockpit-Design, in der Prüfzelle und bei den Zusatzinstrumenten. Plug-ins zeigen dazu den Stromanteil: „4,5 l/100 km + 8,3 kWh/100 km“. Die Reichweite zählt Tank und Akku zusammen. E-Autos bleiben bei kWh/100 km.", refs: [164, 165] },
      { kind: "neu", text: "Hybridautos haben die Betriebsart „Nur Verbrenner“: Nur der Motor treibt an, ohne E-Boost, ohne elektrisches Fahren und ohne Rekuperation. Es gibt sie für Vollhybride, Plug-ins und Mildhybride, aber nicht für Range Extender.", refs: [166, 167] },
      { kind: "behoben", text: "Im Cockpit stand bei Hybridautos als Fahrmodus immer „Plaid“. Jetzt heißt das Feld „Betriebsart“ und wechselt per Tippen, Klick oder Enter zwischen Hybrid, EV, Sport, Laden und Nur Verbrenner, in jedem Design.", refs: [166, 167] },
      { kind: "behoben", text: "Die Zusammenfassung des Motors auf der Werkbank zeigt bei Hybridautos wieder PS, Drehmoment, Vmax und die anderen Werte. Vorher stand dort „–“ oder noch der Wert des vorigen Autos.", refs: [166, 167] },
    ],
  },
  {
    date: "2026-11-24",
    title: "Reifen werden beim Burnout heiß",
    items: [
      { kind: "behoben", text: "Bei einem Burnout und mit blockierten Rädern heizen sich die Reifen jetzt auf. Die Reibung der durchdrehenden oder rutschenden Räder erwärmt die Lauffläche, nach 5 s Burnout eines starken Hecktrieblers sind es etwa 140–160 °C. Das Reifenfeld und das Zusatzinstrument (in jedem Cockpit-Design) zeigen die Temperatur. Ab etwa 130 °C leuchtet die Reifenleuchte, und es erscheint „Lauffläche überhitzt“. Zu heiße Reifen haben weniger Grip, kalte Semi-Slicks und Slicks greifen schlechter. Ein langer Burnout verschleißt das Profil: Nach einigen zehn Sekunden vibriert der Reifen, am Ende versagt er („nachsichtig“: nur Gripverlust, „aus“: kein Verschleiß). Mit heißer Lauffläche raucht es stärker. Das gilt für alle Fahrzeuge, auch E-Autos und Allradler.", refs: [149, 152] },
    ],
  },
  {
    date: "2026-11-23",
    title: "E-Tuner: Max. Motordrehzahl für mehr Vmax, viel stärkere Motoren mit Axialfluss und Ölkühlung, Reifen überhitzen und platzen über dem Geschwindigkeitsindex",
    items: [
      { kind: "neu", text: "Reifen haben jetzt Grenzen: Wer schneller fährt, als der Geschwindigkeitsindex erlaubt (z. B. W = 270 km/h), heizt die Reifen auf. Erst kommt „Reifen überhitzen“ mit gelber Reifenleuchte, dann vibriert der Reifen und hat weniger Grip, am Ende platzt er: kaum Grip, hoher Rollwiderstand, das Fahrzeug fährt nur noch langsam. 10 % zu schnell hält ein paar Minuten, 25 % etwa eine Minute. Das gilt für Autos, Motorräder, Lkw, Busse und E-Autos und folgt der Realismus-Einstellung („nachsichtig“: kein Platzer, „aus“: kein Schaden). Im Stand hilft „Reifen wechseln“ im Rollenprüfstand. Neues Feld und Zusatzinstrument „Reifen“ in jedem Cockpit-Design, dazu leises Rumpeln, Vibration auf dem Handy und Qualm beim Platzer.", refs: [144, 148] },
      { kind: "neu", text: "Im E-Tuner (Werkbank, „Elektromotoren“) geht die Motorgröße jetzt bis 400 %, beim Plaid also bis etwa 1000 kW je Motor. Neu sind die „Motorbauart“ (Radialfluss wie ab Werk oder Axialfluss: leichter und stärker, aber teurer und höchstens 10 000 1/min) und die „Motorkühlung“ (Wassermantel, Stator-Ölsprühkühlung oder direkte Wicklungs-Ölkühlung: mehr Dauerleistung, der Motor regelt erst später ab). Größere Motoren wiegen mehr, werden wärmer und brauchen mehr Strom; mit 800 V reicht der halbe. Die Zusammenfassung zeigt die Dauerleistung und die Wärme je Motor. Akku, Wechselrichter und Haftung begrenzen weiter: „Maximum“ baut jetzt das schnellste statt des schwersten Autos: Motoren nur so groß, wie Akku und Wechselrichter sie nutzen können, der kleinste Akku, der den vollen Strom liefert, und Axialfluss, wenn er schneller ist. Der Plaid kommt so auf etwa 2650 PS, 0–100 in 2,75 s und 420 km/h. Wechselst du die Motorbauart, passt sich die Untersetzung an die neue Drehzahlgrenze an.", refs: [141, 147] },
      { kind: "neu", text: "Im E-Tuner (Werkbank, „Getriebe und Vmax“) lässt sich die „Max. Motordrehzahl“ bis 25 000 1/min anheben, ab Werk steht der Wert des Autos (Plaid 20 000 1/min). Das braucht eine Karbonhülse um den Rotor: etwas mehr Gewicht und mehr Verluste bei hoher Drehzahl. Oben fällt das Moment weiter ab, die Leistung begrenzen Akku und Motoren. Mit ausgeschaltetem Begrenzer fährt der Plaid so etwa 415 statt 335 km/h. Der Vmax-Begrenzer reicht bis zur neuen Grenze, die Zusammenfassung zeigt „begrenzt durch Motordrehzahl“, „Luftwiderstand“ oder „Begrenzer“.", refs: [139, 140] },
    ],
  },
  {
    date: "2026-11-22",
    title: "Elektroantrieb in der Werkbank, 2-Gang-Getriebe und Vmax für E-Autos, Live-Reichweite für alle Fahrzeuge und Fahrstufen P N D, Bremse hält bei der Automatik die Antriebsräder, Katheizen nach dem Kaltstart",
    items: [
      { kind: "neu", text: "Kaltstart wie im echten Auto: Neuere Benziner (ab Euro 3) heizen nach dem Start ihren Katalysator. Etwa 20–60 s läuft der Leerlauf bei rund 1200–1500 1/min, die Zündung kommt sehr spät, der Motor verbraucht mehr und klingt rauer. Danach bleibt der Leerlauf leicht erhöht und sinkt mit der Kühlmitteltemperatur, bis der Motor bei etwa 70 °C normal läuft. Diesel ab Euro 5 heben den Leerlauf an und spritzen nach, um den Kat zu heizen. Ältere Motoren wie der Supra 2JZ haben nur einen leicht erhöhten Kaltleerlauf wie mit Choke. Mit „Motor warm starten“ läuft der Motor sofort im normalen Leerlauf.", refs: [135, 137] },
      { kind: "neu", text: "„Kat-Temp“: Die Temperatur des Katalysators steht als Feld im digitalen Cockpit, als Zusatzinstrument in jedem Cockpit-Design und als Anzeige in der Prüfzelle, bei allen Motoren mit Kat. Während der Kat heizt, leuchtet in jedem Cockpit-Design und in der Prüfzelle die grüne Kontrollleuchte „Kat heizt“, und das Feld ist in Signalfarbe. Mit eingeschalteten Hinweisen erscheint zusätzlich kurz „Kat heizt“.", refs: [135, 137] },
      { kind: "geändert", text: "E-Tuner: Jetzt gehen bis zu 4 Motoren je Achse, also bis zu 8 insgesamt. Änderungen wirken sofort wie beim Verbrenner, der Knopf „Anwenden“ entfällt.", refs: [136] },
      { kind: "neu", text: "Drei neue fertige Autos mit eigenem Motor: Cupra Leon Sportstourer VZ 2.0 TSI 4Drive (333 PS, 420 Nm, DSG, Allrad), Audi A1 1.4 TFSI (122 PS, 7-Gang S tronic) und BMW 116i F20 (136 PS, 6-Gang-Handschalter, Hinterradantrieb). Du findest sie in der Fahrzeugliste, im Sandbox-Assistenten und ihre Motoren in der Motorliste.", refs: [131, 132] },
      { kind: "neu", text: "Drei neue Cockpit-Designs im Stil bekannter Kombiinstrumente: „Spanisch Kupfer (digital)“ (volldigital, dunkel mit Kupferakzenten und großem Tempo in der Mitte), „Ingolstadt Rot“ (zwei Rundinstrumente mit roten Zeigern und roter Beleuchtung) und „München Orange“ (orange Beleuchtung, Verbrauchsanzeige im Drehzahlmesser). Steht das Design auf „Automatisch“, nimmt ein Fahrzeug aus der Bibliothek, das ein eigenes Kombiinstrument mitbringt, dieses Design.", refs: [133] },
      { kind: "behoben", text: "Auf schmalen Handys (360–420 px) überdecken sich die Bedienelemente unten nicht mehr: Schaltknöpfe, P N D, Halten, Bremse und Gas sitzen neben Zündschlüssel, Starter und „Prüfstand und Ton“, alle mindestens 44 px groß. Die Beschriftungen unter Schlüssel und Starter entfallen dort.", refs: [133] },
      { kind: "neu", text: "Jedes Fahrzeug zeigt jetzt seine Reichweite, auch Benziner und Diesel: Tankinhalt geteilt durch den Verbrauch der letzten Kilometer und Minuten, live und ohne Sprünge. Sie steht in jedem Cockpit-Design neben Tank oder Ladezustand und in der Prüfzelle neben dem Tankinhalt. Auf dem Motorprüfstand ohne Fahrzeug bleibt sie ausgeblendet.", refs: [129, 130] },
      { kind: "behoben", text: "Im E-Tuner lassen sich jetzt 4 Motoren wählen, z. B. 2 vorn und 2 hinten wie beim Rimac, aber auch 1 + 3, 3 + 1, 0 + 4 oder 4 + 0. Die Achse, die du gerade einstellst, bleibt, die andere gibt nach.", refs: [127, 128] },
      { kind: "geändert", text: "Beim eigenen Fahrzeug kommt der Antrieb zuerst: Motor, Getriebe und Antrieb, dann Reifen, dann Gewicht, cW-Wert und Stirnfläche, zuletzt der Tank.", refs: [127, 128] },
      { kind: "geändert", text: "Der E-Tuner sitzt jetzt in der Werkbank: Mit einem Elektroauto zeigt sie statt der Motorplatten die Platten „Elektromotoren“, „Getriebe und Vmax“, „Akku“ und „Kühlung und Reifen“ im gleichen Look wie beim Verbrenner, dazu eine Zusammenfassung mit PS, Vmax, 0–100 und Reichweite. Gespeichert wird weiter je Fahrzeug, „Auf Werkszustand“ setzt zurück.", refs: [108, 125] },
      { kind: "neu", text: "2-Gang-Getriebe für E-Autos wie bei Porsche Taycan und Audi e-tron GT: kurzer 1. Gang (etwa 15 : 1) zum Anfahren, langer 2. Gang (etwa 8 : 1) für Vmax, mit einstellbarem Schaltpunkt und kurzer Zugkraftunterbrechung beim Schalten. Die Untersetzung lässt sich auch beim 1-Gang-Getriebe ändern.", refs: [108, 124, 125] },
      { kind: "neu", text: "Den Vmax-Begrenzer von E-Autos kannst du in der Werkbank anheben, bis zur Drehzahlgrenze der Motoren. Am rechten Anschlag ist er aus, dann steht „begrenzt durch Motordrehzahl“.", refs: [108, 125] },
      { kind: "geändert", text: "Die Reichweite ist jetzt live: Ladezustand mal Akkuinhalt geteilt durch den Verbrauch der letzten Kilometer und Minuten. Wer zügig fährt, sieht sie sinken, Rekuperation hebt sie sanft an. Das gilt in jedem Cockpit, im E-Tacho und im Rollenprüfstand.", refs: [108, 125] },
      { kind: "geändert", text: "Die Werte des Elektroautos (Ladezustand, Reichweite, Akkuleistung, Rekuperiert, Ø Verbrauch, Akku, Temperaturen) stehen im Rollenprüfstand in derselben Liste wie Tempo und Vmax. „Laden auf 90 %, 100 %, 10 %“ ersetzt „Volltanken“.", refs: [108, 125] },
      { kind: "neu", text: "Fahrstufen P, N und D statt ▲ D ▼ neben den Pedalen eines Elektroautos. P zieht die Parkbremse, N nimmt den Antrieb weg. Löst „Halten“ die Parkbremse, springt die Fahrstufe auf N.", refs: [108, 125] },
      { kind: "behoben", text: "Der Verbrauch eines Elektroautos zeigt beim Rekuperieren keine negativen Werte mehr, sondern den Durchschnitt der Fahrt.", refs: [108, 125] },
      { kind: "behoben", text: "Auf dem Handy ist die Leistungsanzeige im E-Tacho kleiner, Tempo und Anzeigen passen wieder auf den Schirm. Felder, Knöpfe und Auswahllisten der Werkbank sind dort mindestens 44 px hoch, nichts ragt mehr über den Rand.", refs: [120, 125] },
      { kind: "behoben", text: "Automatik: Vollgas bei voll getretener Bremse lässt die Räder nicht mehr frei durchdrehen. Die Bremse hält jetzt auch die Antriebsräder, der Motor bleibt auf der Festbremsdrehzahl des Wandlers (z. B. ≈ 2000 1/min beim Land Cruiser statt durchdrehender Räder). Bei starken Hecktrieblern wie 530d und E 220 d nimmt die Steuerung wie in echt Motormoment zurück, damit die Bremse hält (≈ 1800 statt über 4000 1/min). Das Getriebeöl wird dabei schnell heiß.", refs: [104, 118, 119] },
      { kind: "geändert", text: "0–100 km/h zählt erst, wenn du aus dem Stand mit Gas losfährst (Gas gegen die Bremse zählt noch nicht). Gehst du unterwegs vom Gas oder bremst, wird der Lauf verworfen; kurze Schaltpausen sind erlaubt.", refs: [122, 123] },
      { kind: "geändert", text: "Schaltgetriebe warnen erst ab 130 °C Öltemperatur, weil sie keinen Schutzmodus haben. Die Erwärmung selbst war schon realistisch (etwa 10 °C pro Minute unter Dauervollgas).", refs: [53, 123] },
    ],
  },
  {
    date: "2026-11-21",
    title: "Elektroautos mit E-Tuner und E-Tacho, Zusatzinstrumente im Look jedes Cockpits, Druckluft, Retarder und AdBlue, Kurven mit Schräglage, Reifenqualm, aufgeräumter Rollenprüfstand, Einstellungen pro Fahrzeug und Getriebeölkühler",
    items: [
      { kind: "neu", text: "Elektroautos: Tesla Model S Long Range, Model S Plaid, Model X Plaid, Model Y Performance, Lucid Air Sapphire, VW ID.3 und ID.4 GTX. Sie stehen unter „Elektro“ in der Fahrzeugliste und im Start-Assistenten. Statt Zündschlüssel und Starter gibt es „Ready“, die Motoren hängen ohne Kupplung und Gänge direkt an den Rädern.", refs: [108, 115] },
      { kind: "neu", text: "Echte E-Physik: Der Akku bricht unter Last ein, wird warm und nimmt voll oder kalt kaum Rekuperation an. Gas lupfen und leicht bremsen rekuperiert, Allradler verteilen die Kraft auf die Achse mit Grip. Fahrmodi Chill, Sport und Plaid.", refs: [108, 115] },
      { kind: "neu", text: "Jedes Cockpit-Design hat eine Elektro-Variante: Leistungsanzeige mit grüner Rekuperation statt Drehzahlmesser, Ladezustand statt Tank, Reichweite und Ready-Leuchte. Neu ist das Design „E-Tacho“ mit Ladezustand, Reichweite, kWh/100 km, Akkutemperatur und Fahrmodus. „Automatisch“ wählt es im Elektroauto.", refs: [108, 115] },
      { kind: "neu", text: "E-Tuner: Motoren (1 bis 4, vorn und hinten), Motorgröße, Wechselrichterstrom, Akku (kWh, Zelltyp, C-Rate, 400/800 V), Kühlung und Reifen, gespeichert je Fahrzeug. Live siehst du PS und kW, was begrenzt, 0–100 und Reichweite. Bis etwa 2800 PS, solange Akkustrom, Wechselrichter und Haftung mitspielen. „Auf Werkszustand zurücksetzen“ bringt den Serienzustand zurück.", refs: [108, 115] },
      { kind: "neu", text: "Elektroautos klingen nach Elektroauto: Motor und Wechselrichter heulen mit der Drehzahl, dazu kommt das Getriebeheulen unter Last.", refs: [108, 115] },
      { kind: "neu", text: "Neues Zusatzinstrument „Getriebeöl“, rund oder als Balken: gelb ab der Warnschwelle, rot ab dem Notlauf des Getriebesteuergeräts (beim Handschalter ab der Schadensgrenze), passend zur Getriebeart. Es erscheint, sobald ein Fahrzeug auf dem Prüfstand steht.", refs: [53, 83, 109] },
      { kind: "neu", text: "Drehen die Räder durch oder blockieren sie, steigt unter den Instrumenten ein Hauch Reifenqualm auf, je mehr Schlupf und Tempo, desto mehr. Wird der Motor zu heiß, dampft es über dem Cockpit bzw. dem Motor-Schnittbild, bei kritischer Hitze oder Motorschaden dichter. Ein Motorschaden oder viel zu heißes Öl zeigt sich als bläulicher Rauch, ein rußender Diesel als dunkle Wolke. Abschalten lässt sich das unter Einstellungen › Effekte (Rauch/Dampf).", refs: [110, 114] },
      { kind: "geändert", text: "Die Zusatzinstrumente passen sich jetzt dem Cockpit-Design an: elfenbeinfarbene Blätter mit Chromring im Oldschool, orange Beleuchtung in der Nachtfahrt, tiefe Röhren in der Sportlimousine und kräftige Lkw-Instrumente im Nutzfahrzeug. In Digital, Head-up, Renn-Dash und Motorrad erscheinen sie als Kacheln oder Segmentbalken im Stil des Displays. Grenzwerte bleiben überall gelb.", refs: [83, 109] },
      { kind: "geändert", text: "Rollenprüfstand aufgeräumt: Jede Einstellung gibt es nur noch einmal. Oben stehen die Anzeigen (Gang, Tempo, Vmax, 0–100, Getriebeöl, Tankinhalt, Bordcomputer), darunter die Abschnitte „Getriebe“ (Getriebeart, Achsübersetzung, Ölkühler, Gänge und Zugkraftdiagramm), „Fahrzeug & Reifen“ (Fahrzeugtyp, fertiges Fahrzeug, Vmax-Begrenzer, Karosserie, Reifen) und „Umwelt & Assistenten“. Die berechnete Vmax steht nur noch einmal, unter dem Zugkraftdiagramm.", refs: [112, 113] },
      { kind: "geändert", text: "Einstellungen gelten pro Fahrzeug: Eigene Gänge, Getriebeart, Achsübersetzung, Reifen, Antrieb, Karosserie, Tankgröße, Vmax-Begrenzer und Ölkühler bleiben beim Fahrzeug, an dem du sie geändert hast. Ein anderes Fahrzeug startet im Werkszustand, beim Zurückwechseln sind deine Änderungen wieder da. Bisher gespeicherte Gänge übernimmt das zuletzt gefahrene Fahrzeug.", refs: [112, 113] },
      { kind: "neu", text: "„Auf Werkszustand zurücksetzen“ unter „Fahrzeug & Reifen“ verwirft die eigenen Änderungen am aktuellen Fahrzeug.", refs: [112, 113] },
      { kind: "neu", text: "Lkw und Bus haben jetzt Druckluftbremsen: Der Kompressor füllt den Vorrat bis 10 bar, jede Bremsung kostet Luft. Unter 5,5 bar leuchtet die rote Warnleuchte, unter 4,5 bar greifen die Federspeicher. Der Druck steht im Nutzfahrzeug-Design und als Zusatzinstrument „Druckluft“.", refs: [83, 117] },
      { kind: "neu", text: "Retarder für Lkw und Bus: Stufe 0–5 mit „−“ und „+“ im Nutzfahrzeug-Design, daneben die Bremsleistung. Er bremst bei Tempo kräftig und lässt bei Schrittgeschwindigkeit nach, zum Anhalten braucht es die Bremse.", refs: [83, 117] },
      { kind: "neu", text: "AdBlue bei Dieseln mit SCR: Der Tank leert sich mit etwa 5 % des Dieselverbrauchs. Bei Reserve leuchtet die AdBlue-Leuchte, ist er leer, blinkt sie und der Motor läuft im Notlauf mit weniger Leistung. Beim Tanken wird AdBlue mit aufgefüllt.", refs: [83, 117] },
      { kind: "neu", text: "Neue Anzeigen in allen Cockpits: Ansauglufttemperatur und Batteriespannung (12,6 V aus, rund 14,2 V bei laufendem Motor, beim Lkw 24-V-Bordnetz), auch in der Prüfzelle.", refs: [83, 105, 117] },
      { kind: "neu", text: "Flachland, Mittelgebirge und Alpen haben jetzt Kurven. Auf dem Motorrad zeigt das Cockpit die Schräglage, die das Tempo in der Kurve verlangt, in Signalfarbe, wenn der Reifen das nicht mehr hält.", refs: [83, 117] },
      { kind: "neu", text: "Getriebeölkühler wählbar: „Serie“, „Ölkühler (Zubehör)“ (Luft-Öl-Kühler im Fahrtwind, kühlt bei schneller Fahrt deutlich, im Stand kaum) und „Aus“ bei Getrieben, die ab Werk einen Kühler haben.", refs: [112, 113, 100] },
    ],
  },
  {
    date: "2026-11-20",
    title: "Engine Builder, Nutzfahrzeug-Cockpit, Getriebeöltemperatur und echte Launch Control",
    items: [
      { kind: "neu", text: "Engine Builder im Hauptmenü (Tor 2): Motor Schritt für Schritt bauen, von Kraftstoff und Block über Zylinderkopf, Gemisch, Turbo, Abgas und Kühlung bis zu Begrenzer und Steuergerät. Zu jeder Wahl steht dabei, was sie bewirkt, daneben siehst du Hubraum, Leistung, Drehmoment und Gewicht live. Unbaubare Werte halten „Weiter“ auf.", refs: [72, 107] },
      { kind: "neu", text: "Eigene Motoren speichern, umbenennen und löschen. Ein fertiger Motor lässt sich direkt im Stand hochdrehen (Zündung, Starter, Handgas, Ton) oder in der Sandbox fahren. Er steht auch in der Werkbank und bei „Eigenes Fahrzeug“ zur Wahl.", refs: [72, 107] },
      { kind: "neu", text: "Cockpit-Design „Nutzfahrzeug“: Tacho bis 125 km/h mit Markierung des Begrenzers, Drehzahlmesser mit grünem Bereich (Drehmomentplateau) und Anzeige der Motorbremse. Mit „Automatisch“ erscheint es bei Lkw und Bus von selbst.", refs: [83, 106] },
      { kind: "neu", text: "Zusatzinstrumente wie im Tuning-Auto: Ladedruck, Öldruck, Öltemperatur, Lambda und Abgastemperatur, als Rundinstrumente oder Balken, unter „+ Zusatzanzeigen“ im Cockpit.", refs: [83, 106] },
      { kind: "neu", text: "Tuning-Leiste: Ladedruck Soll und Ist, Zündung bzw. Förderbeginn gegenüber dem Kennfeld, Vollast-λ bzw. Rauchgrenze, Klopfen und die Leistungsgrenze des Steuergeräts, mit Hinweis, wenn sie greift.", refs: [83, 106] },
      { kind: "neu", text: "Das Getriebe hat jetzt eine eigene Öltemperatur. Sie steigt unter Last, beim Anfahren am Berg und mit schleifender Kupplung, und der Fahrtwind kühlt. Kaltes Öl ist zäh und kostet etwas Leistung. Zu sehen ist sie im Getriebe-Pult und als Feld „Getriebeöl“ im Digital-Cockpit.", refs: [53, 102] },
      { kind: "neu", text: "Wird das Getriebe zu heiß, leuchtet die Lampe „Getriebe heiß“. DSG und Automatik gehen in den Notlauf und begrenzen die Leistung. Mit „Realistisch“ kann das Getriebe Schaden nehmen, mit „Sandbox“ nicht.", refs: [53, 102] },
      { kind: "geändert", text: "Launch Control arbeitet jetzt wie im echten Auto: Die Drosselklappe bleibt offen, ein zweiter Drehzahlbegrenzer hält die Startdrehzahl, und Turbomotoren bauen mit Spätzündung schon im Stand Ladedruck auf. Der Skyline GT-R R34 schafft damit 0–100 in etwa 5,4 s.", refs: [38, 101, 103] },
      { kind: "behoben", text: "Nissan RB26DETT (Skyline GT-R): Die Nockenwelle ist jetzt anhand der Werks-Steuerzeiten als milde Turbo-Nocke eingeschätzt. Das Drehmoment liegt früher an (386 Nm, Plateau ab 3500 1/min) und die Leistung realistisch bei 216 kW statt 244 kW.", refs: [89, 103] },
    ],
  },
  {
    date: "2026-11-16",
    title: "Geführter Start, einfachere Ansichten und Credits",
    items: [
      { kind: "neu", text: "Die Sandbox führt jetzt Schritt für Schritt hinein: Fahrzeugart, Fahrzeug (mit PS, Gewicht, Getriebe und Tank), Strecke und zum Schluss „Kurz erklärt“, wo Zündung, Gas, Schalten, Handbremse, Tempomat, Umwelt und Einstellungen liegen. „Weiter wie zuletzt“ bleibt der schnelle Weg hinein.", refs: [93, 95] },
      { kind: "neu", text: "Eigenes Fahrzeug direkt beim Start: Auto, Lkw oder Motorrad mit eigenem Gewicht, cW-Wert, Stirnfläche, Reifen, Antrieb, Getriebe, Tank und einem Motor aus der Bibliothek.", refs: [93, 95] },
      { kind: "geändert", text: "Oben gibt es nur noch zwei Ansichten: Prüfzelle und Cockpit. Renn-Dash ist jetzt ein Cockpit-Design, Kompakt steckt im Design Head-up (mit Drehzahl und Leistung groß). Deine bisherige Wahl wird übernommen.", refs: [94, 96] },
      { kind: "geändert", text: "Das Cockpit-Design wählst du in den Einstellungen aus einer kurzen Liste mit Name und Beschreibung, direkt unter „Cockpit“.", refs: [94, 96] },
      { kind: "neu", text: "Renn-Dash im Cockpit mit Kontrollleuchten, (P)-Leuchte, Tempomat-Anzeige und Tankanzeige.", refs: [94, 96] },
      { kind: "neu", text: "„Credits“ im Hauptmenü: wer die Prüfzelle gebaut hat.", refs: [94, 96] },
      { kind: "geändert", text: "Die Reifengröße wählst du jetzt aus drei Listen: Breite, Querschnitt und Zoll, darunter stehen Durchmesser und Abrollumfang. Es gibt passende Größen für Autos, Motorräder sowie Lkw und Busse. Ungewöhnliche Kombinationen bekommen einen Hinweis. Ein gespeichertes eigenes Fahrzeug wird übernommen.", refs: [97, 98] },
      { kind: "neu", text: "In der Fahrzeugliste beim Start gibt es „+ Neues erstellen“: Das Formular für ein eigenes Fahrzeug öffnet sich direkt mit der passenden Fahrzeugart.", refs: [97, 98] },
    ],
  },
  {
    date: "2026-11-15",
    title: "Handbremse und Auto-Hold",
    items: [
      { kind: "neu", text: "Handbremse mit Auto-Hold: Im Stand hält sie das Auto von selbst, auch am Berg, Gas geben löst sie. Rote (P)-Leuchte in jedem Cockpit und eine P-Taste neben der Bremse; Auto-Hold lässt sich in den Einstellungen abschalten.", refs: [91, 92] },
      { kind: "behoben", text: "Das Auto rollt im Stand nicht mehr von selbst los, und mit angezogener Handbremse lassen sich die Übersetzungen ändern.", refs: [91, 92] },
    ],
  },
  {
    date: "2026-11-14",
    title: "Was ist neu",
    items: [
      { kind: "neu", text: "„Was ist neu“ im Hauptmenü: alle Änderungen auf einen Blick, mit Hinweis auf Neues seit deinem letzten Besuch.", refs: [50, 88] },
      { kind: "behoben", text: "Das Fenster „Fehler melden“ ist jetzt richtig gestaltet.", refs: [50, 88] },
    ],
  },
  {
    date: "2026-11-12",
    title: "Lkw, Busse und neue Cockpits",
    items: [
      { kind: "neu", text: "Lkw und Busse: Lkw- und Busdiesel, Motorbremse, Sattelzug und Stadtbus.", refs: [31, 82] },
      { kind: "neu", text: "Sechs neue Cockpit-Designs: Nachtfahrt, Sportlimousine, Oldschool, Digital, Head-up und Motorrad.", refs: [83, 84] },
      { kind: "neu", text: "„Fehler melden“ direkt im Spiel, mit Diagnose, die du vor dem Absenden prüfen kannst.", refs: [55, 79] },
      { kind: "neu", text: "Zündschlüssel und Startknopf; der Ton ist gleich eingeschaltet.", refs: [85] },
      { kind: "geändert", text: "Ruhigere Bedienleiste: Hinweise zu Grenzwerten erscheinen als kurze Einblendungen.", refs: [85] },
      { kind: "geändert", text: "Handy und Tablet: Touch wird erkannt, der Bildschirm bleibt an, kurze Vibration als Rückmeldung; neue Einstellungen dazu.", refs: [44, 66, 80] },
    ],
  },
  {
    date: "2026-11-08",
    title: "Strecken, Tank und Schaltknöpfe",
    items: [
      { kind: "neu", text: "Strecken mit Höhenprofil: Flachland, Hügel, Alpenpass, Bergauf und Bergab.", refs: [48, 57] },
      { kind: "neu", text: "Vor der Sandbox wählst du eine Strecke; der Tempomat hat Symbole und eine Markierung am Tacho.", refs: [61] },
      { kind: "neu", text: "Tank mit echtem Volumen, Tankuhr, Reservelampe und Volltanken; die Tankgröße ist einstellbar.", refs: [75, 76] },
      { kind: "neu", text: "Schaltknöpfe in der Bedienleiste, mit Einstellung und Beispielbild.", refs: [71] },
      { kind: "neu", text: "Einstellung für den Gashebel auf der Rolle: zurückfedern oder Handgas.", refs: [64] },
      { kind: "neu", text: "Citroën C1 1.0 (2008, 68 PS) in der Bibliothek; Motorräder mit echtem Gewicht.", refs: [65, 67] },
      { kind: "behoben", text: "Die Motorliste zeigt wieder die passenden Autos zum Motor.", refs: [69] },
      { kind: "behoben", text: "Cockpit am Handy: Tempomat und Mitteldisplay rutschen unter die kleinen Anzeigen.", refs: [68, 70] },
      { kind: "behoben", text: "Schaltknöpfe und Bremse sitzen auf Höhe des Gashebels.", refs: [73] },
    ],
  },
  {
    date: "2026-11-07",
    title: "Hauptmenü, Tempomat und Ansichten",
    items: [
      { kind: "neu", text: "Hauptmenü mit Werkstatttoren und Einstellungen; Einheiten gelten jetzt überall.", refs: [24, 42, 45] },
      { kind: "neu", text: "Tempomat und Limiter.", refs: [30, 46] },
      { kind: "neu", text: "Ansichten: Cockpit-Kombiinstrument, Renn-Dash und Kompakt.", refs: [26, 47] },
      { kind: "neu", text: "Tacho-Skala wählbar; das Fahrzeug passt sich dem gewählten Serienmotor an.", refs: [49] },
      { kind: "neu", text: "Bremspedal auf dem Handy.", refs: [52] },
      { kind: "behoben", text: "Der Linienschreiber läuft in allen Ansichten.", refs: [51] },
      { kind: "behoben", text: "Der Gashebel federt auf der Rolle zurück; das Cockpit zeigt Gefälle.", refs: [54] },
      { kind: "behoben", text: "Motor aus im Gang: Die Kupplung bleibt geschlossen, das Auto rollt nicht einfach weiter.", refs: [56] },
    ],
  },
  {
    date: "2026-11-06",
    title: "Bordcomputer",
    items: [
      { kind: "neu", text: "Bordcomputer mit Gesamtkilometern und Trip A samt Durchschnittsverbrauch.", refs: [40, 41, 43] },
    ],
  },
  {
    date: "2026-11-03",
    title: "Tuning, Motorräder und Fahrzeuge",
    items: [
      { kind: "neu", text: "Tuning-Stufen, Drehmomentbegrenzung im Steuergerät und Pops & Bangs.", refs: [16, 18, 35] },
      { kind: "neu", text: "Motorräder: eigene Bauformen, Luftkühlung, Motorbibliothek und Motorrad auf der Rolle.", refs: [25, 36] },
      { kind: "neu", text: "Fahrzeuge mit Reifen und Traktion, dazu fertige Autos zur Auswahl.", refs: [22, 37] },
      { kind: "neu", text: "Umwelt und Fahrassistenten: Nässe, Schnee und Eis, ABS, ASR, ESP und Kontrollleuchten.", refs: [23, 39] },
    ],
  },
  {
    date: "2026-11-02",
    title: "Diesel, Benziner und Rollenprüfstand",
    items: [
      { kind: "neu", text: "Diesel und Benziner mit realistischem Verbrennungsmodell.", refs: [3, 17] },
      { kind: "neu", text: "Turbo, Motortemperatur, Belastungsgrenzen und Motorgewicht.", refs: [4, 12] },
      { kind: "neu", text: "Rollenprüfstand mit Handschaltung, DSG und CVT.", refs: [14, 19] },
      { kind: "neu", text: "Motorbibliothek mit 17 Serienmotoren; Kühler bis 2000 kW.", refs: [15, 27] },
      { kind: "neu", text: "Motor warm oder kalt starten; Gasannahme einstellbar, Abgas kühlt realistisch ab.", refs: [28, 29] },
      { kind: "neu", text: "Vmax-Begrenzer, auf Wunsch abschaltbar.", refs: [32, 34] },
      { kind: "neu", text: "Einheiten per Klick wechseln (PS, lb·ft, l/100 km …).", refs: [21] },
      { kind: "geändert", text: "Steuerung: S bremst, der Anlasser liegt auf A.", refs: [20] },
    ],
  },
  {
    date: "2026-10-29",
    title: "Motorsound",
    items: [
      { kind: "neu", text: "Motorsound, live aus Drehzahl und Last erzeugt.", refs: [6, 11, 13] },
    ],
  },
  {
    date: "2026-10-28",
    title: "Die erste Prüfzelle",
    items: [
      { kind: "neu", text: "Werkbank zum Motorbau, Instrumente, Linienschreiber und Bedienpult.", refs: [5, 8] },
    ],
  },
];

export const KIND_LABEL: Record<ChangeKind, string> = { neu: "Neu", geändert: "Geändert", behoben: "Behoben" };

/** Problems with the data (empty = valid): dates, order, texts and refs. */
export function validateChangelog(list: ChangelogEntry[]): string[] {
  const out: string[] = [];
  let prev = "";
  for (const e of list) {
    const d = new Date(`${e.date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== e.date) out.push(`ungültiges Datum ${e.date}`);
    if (prev && e.date >= prev) out.push(`${e.date} nicht absteigend sortiert (nach ${prev})`);
    prev = e.date;
    if (!e.title.trim()) out.push(`${e.date}: Titel fehlt`);
    if (!e.items.length) out.push(`${e.date}: keine Einträge`);
    for (const it of e.items) {
      if (!it.text.trim()) out.push(`${e.date}: leerer Text`);
      if (!(it.kind in KIND_LABEL)) out.push(`${e.date}: unbekannte Art ${it.kind}`);
      if (!it.refs.length || it.refs.some((r) => !Number.isInteger(r) || r <= 0)) out.push(`${e.date}: ungültige Verweise bei „${it.text}“`);
    }
  }
  return out;
}

/** Entries newer than the date the player last saw (all when never seen). */
export function unseenEntries(list: ChangelogEntry[], seen: string | null): ChangelogEntry[] {
  return seen ? list.filter((e) => e.date > seen) : list;
}
