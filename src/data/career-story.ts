// Career (#42): the story, chapters 1–5. Short scenes, one line at a time, a few choices with small consequences.
// Chapter 1 "Die Schrottkarre" (v1), 2 "Die Passstraße", 3 "Jeder Tropfen zählt", 4 "Nightline", 5 "Alpenpass".
// Data only (no logic, no DOM): src/data/career.ts runs it, src/ui/career.ts shows it.

export type Who = "gerd" | "dennis" | "you" | "brief" | "kemper" | "speaker" | "sponsor" | "kraemer";
export const WHO: Record<Who, string> = {
  gerd: "Gerd", dennis: "Dennis", you: "Du", brief: "Brief", kemper: "Frau Kemper (Autohaus)", speaker: "Streckensprecher",
  sponsor: "Frau Brandt (Mühle Heimbach)", kraemer: "Herr Krämer",
};

export interface Choice {
  label: string;
  /** Bet on the next rival race, €. */
  bet?: number;
  /** Paid out at once, €. */
  money?: number;
  /** Remembered (in `done`) for later scenes and effects. */
  flag?: string;
  reply: string;
  /** Who answers; Dennis if not set. */
  by?: Who;
}

export interface Scene {
  id: string;
  lines: [Who, string][];
  choices?: Choice[];
  /** Extra lines at the end when a flag is set (a consequence of an earlier choice). */
  alt?: { flag: string; lines: [Who, string][] }[];
}

export const SCENES: Record<string, Scene> = {
  // --- chapter 1: Die Schrottkarre ---------------------------------------------------------------------------------
  intro: {
    id: "intro",
    lines: [
      ["brief", "Ihr Onkel Heinz hinterlässt Ihnen seine Werkstatt in Heimbach, drei alte Autos auf dem Hof und 3000 €. Eines dürfen Sie behalten."],
      ["gerd", "Du bist also der Neffe. Ich bin Gerd, von nebenan. Heinz und ich haben 30 Jahre Motoren gemacht."],
      // the chosen starting car's line comes in here (career.ts introScene, #199)
      ["gerd", "Der C1 hat 214 000 drauf. Kupplung rutscht bald, die Reifen sind steinalt. Aber er läuft und säuft nichts."],
      ["dennis", "Ey, ist das die Karre vom alten Heinz? Damit willst du zum Alpenpass-Finale? Viel Spaß."],
      ["gerd", "Das war Dennis von der Nightline-Crew. Lass ihn reden. Erst mal: Der Tank ist fast leer."],
    ],
  },
  tanked: { id: "tanked", lines: [["gerd", "Voll. Jetzt verdienst du dir das Geld zurück: Ich hab einen Lieferauftrag für dich."]] },
  jobbed: {
    id: "jobbed",
    lines: [
      ["gerd", "Sauber geliefert. Freitagabend ist Viertelmeile am alten Flugplatz."],
      ["gerd", "Dort fährt jeder gegen seinen Index, also gegen die Bestzeit seines eigenen Modells. Auch mit deiner alten Karre hast du da eine Chance."],
      ["gerd", "Aber merk dir: Ein müder Motor und eine rutschende Kupplung kosten Zeit. Die Werkstatt ist nebenan."],
    ],
  },
  dragged: {
    id: "dragged",
    lines: [
      ["dennis", "Nicht schlecht für 'ne Nähmaschine. Du gegen mich, mein Golf TDI gegen deine Karre. Du kriegst die Vorgabe nach Index."],
      ["dennis", "Und damit es weh tut: Wetten wir?"],
    ],
    choices: [
      { label: "Keine Wette", bet: 0, reply: "Feigling. Na gut, nur um die Ehre." },
      { label: "200 € Wette", bet: 200, reply: "200. Abgemacht." },
      { label: "500 € Wette", bet: 500, reply: "Oho, der Neffe hat Mut. 500!" },
    ],
  },
  rivalWon: {
    id: "rivalWon",
    lines: [
      ["dennis", "… Zufall. Das war Zufall."],
      ["gerd", "Heinz hätte gelacht. Kapitel 1 geschafft. Das Alpenpass-Finale ist noch weit, aber jetzt nimmt dich keiner mehr aus."],
    ],
  },
  rivalLost: {
    id: "rivalLost",
    lines: [
      ["dennis", "Sag ich doch. Komm wieder, wenn die Kiste mehr als einen Hamster hat."],
      ["gerd", "Kopf hoch. Reaktion und Schaltpunkt entscheiden beim Index. Repariere, übe, fahr nochmal gegen ihn."],
    ],
  },

  // --- chapter 2: Die Passstraße -------------------------------------------------------------------------------------
  intro2: {
    id: "intro2",
    lines: [
      ["gerd", "Heinz ist jedes Jahr das Bergrennen am Alpenpass gefahren. Acht Kehren, kein Platz für Fehler."],
      ["gerd", "Bergauf zählt jedes PS, und in den Kehren zählt nur, wie spät du bremst. Nicht wie früh du Gas gibst."],
      ["dennis", "Hab gehört, du willst an den Berg. Ich warte oben. Wie immer."],
      ["gerd", "Vorher: Fahr zu Kemper ins Autohaus. Schau, was es gibt. Eine Probefahrt kostet nichts."],
    ],
  },
  tested2: {
    id: "tested2",
    lines: [
      ["kemper", "Und? Fährt sich anders als Ihr Kleiner, oder? Überlegen Sie es sich. Der Wagen läuft nicht weg. Wahrscheinlich."],
      ["gerd", "Ob du kaufst, ist deine Sache. Samstag ist Training am Alpenpass. Sechs Kilometer, sechs Kurven."],
    ],
  },
  hilled2: {
    id: "hilled2",
    lines: [
      ["speaker", "Und da oben kommt der Neffe vom alten Heinz! Applaus für den Mut!"],
      ["gerd", "In den Kehren gewinnst du nichts, da verlierst du nur. Vorher bremsen, nicht drin."],
      ["you", "Langsam rein, schnell raus. Verstanden."],
      ["dennis", "Training. Süß. Nächste Woche, du und ich, gleiche Strecke. Nach Index, damit du nicht weinst."],
    ],
  },
  rival2Won: {
    id: "rival2Won",
    lines: [
      ["dennis", "In der Kehre 2 … da war Verkehr. Ja. Verkehr."],
      ["gerd", "Da war kein Verkehr. Gut gefahren. Aber komm mal rein, da liegt Post für dich."],
    ],
  },
  rival2Lost: {
    id: "rival2Lost",
    lines: [
      ["dennis", "Oben ist die Luft dünn, was? Komm wieder, wenn du bremsen kannst."],
      ["gerd", "Strafsekunden kosten mehr als PS. Vor der Kehre bremsen, und die Bremsen in Ordnung halten."],
    ],
  },

  // --- chapter 3: Jeder Tropfen zählt ---------------------------------------------------------------------------------
  intro3: {
    id: "intro3",
    lines: [
      ["brief", "Brief der Bank: Auf der Werkstatt Heinz lastet ein Rückstand von 1500 €, zahlbar bis zum Saisonende."],
      ["gerd", "Heinz hat nie über Geld geredet. Jetzt weiß ich, warum."],
      ["gerd", "Sonntag ist der Spritspar-Pokal vom Ortsclub. Sechs Kilometer mit Zeitlimit. Wer am wenigsten verbraucht, gewinnt."],
      ["gerd", "Hier zählen echte Liter, kein Index. Zum ersten Mal ist ein kleines Auto ein Vorteil."],
      ["dennis", "Spritsparen? Das ist kein Rennen, das ist ein Hobby für Rentner."],
    ],
  },
  ecoed3: {
    id: "ecoed3",
    lines: [
      ["sponsor", "Brandt, Mühle Heimbach. Wer so sparsam fährt, passt zu uns. 250 € für einen Aufkleber auf der Tür?"],
      ["dennis", "Ein Mehl-Aufkleber. Das wird ja immer besser."],
    ],
    choices: [
      { label: "Annehmen (+250 €)", money: 250, flag: "sponsor", by: "sponsor", reply: "Wunderbar. Fahren Sie mit Mehl!" },
      { label: "Ablehnen", flag: "nosponsor", by: "gerd", reply: "Heinz hätte auch abgelehnt. Er mochte saubere Türen. Ich merk mir das." },
    ],
  },
  rival3Won: {
    id: "rival3Won",
    lines: [
      ["dennis", "Wie viel? Hast du den Motor unterwegs ausgemacht?"],
      ["gerd", "Der Rückstand ist damit noch nicht weg. Aber in Heimbach redet man jetzt über dich."],
    ],
  },
  rival3Lost: {
    id: "rival3Lost",
    lines: [
      ["dennis", "Diesel, Baby. Sparsam und schnell."],
      ["gerd", "Früh hochschalten, vorausschauend rollen, nicht bremsen. Und das Zeitlimit im Auge behalten."],
    ],
  },

  // --- chapter 4: Nightline ------------------------------------------------------------------------------------------
  intro4: {
    id: "intro4",
    lines: [
      ["kraemer", "Krämer. Dennis' Vater. Ich mache es kurz: Ich kaufe Heinz' alten Prüfstand. 1500 €, bar. Dann ist die Bank zufrieden."],
      ["gerd", "Der Prüfstand war Heinz' ganzer Stolz. Ohne ihn suchen wir Fehler mit der Taschenlampe."],
    ],
    choices: [
      { label: "Verkaufen (+1500 €)", money: 1500, flag: "soldDyno", by: "kraemer", reply: "Vernünftig. Mein Sohn wird sich freuen." },
      { label: "Behalten", flag: "keptDyno", by: "gerd", reply: "Gut so. Mit dem Ding finden wir jeden Fehler schneller. Reparaturen werden billiger." },
    ],
  },
  jobbed4: {
    id: "jobbed4",
    lines: [
      ["gerd", "Drei Kilometer bergab mit vollem Kofferraum. Wurde das Pedal weich? Das nennt man Fading."],
      ["gerd", "Alte Beläge werden heiß und lassen nach. Und jetzt zur Bank, der Rückstand muss weg."],
    ],
  },
  banked4: {
    id: "banked4",
    lines: [
      ["brief", "Zahlungseingang 1500 €. Der Rückstand ist beglichen. Mit freundlichen Grüßen, Ihre Bank."],
      ["dennis", "Mein Vater kocht. Freitagnacht, Startbahn, Vmax. Du gegen meinen 530d. Kein Gejammer danach."],
      ["gerd", "Gewertet wird trotzdem nach Index. Lass ihn reden."],
    ],
  },
  rival4Won: {
    id: "rival4Won",
    lines: [
      ["dennis", "… Okay. Okay. Du kannst fahren."],
      ["dennis", "Am Alpenpass ist das Saisonfinale. Da fahre ich den GTI. Dann ist Schluss mit Glück."],
    ],
  },
  rival4Lost: {
    id: "rival4Lost",
    lines: [
      ["dennis", "Sechs Zylinder, Kleiner. Sechs."],
      ["gerd", "Vollgas bis zum Schluss, sauber schalten. Und der Motor muss gesund sein, sonst fehlt oben raus die Luft."],
    ],
  },

  // --- chapter 5: Alpenpass ------------------------------------------------------------------------------------------
  intro5: {
    id: "intro5",
    lines: [
      ["gerd", "Das Finale. Heinz hat es dreimal gewonnen. Das letzte Mal gegen Krämer senior."],
      ["gerd", "Erst die Qualifikation, und es soll regnen. Auf nasser Straße sind die Kehren viel enger."],
    ],
    alt: [
      { flag: "nosponsor", lines: [["gerd", "Und weil du den Mehl-Aufkleber nicht wolltest: Heinz' letzter Satz Reifen. Nie gefahren. Sind schon drauf."]] },
      { flag: "sponsor", lines: [["sponsor", "Die Mühle drückt Ihnen die Daumen! Hoffentlich hält der Aufkleber bei Regen."]] },
    ],
  },
  qualied5: {
    id: "qualied5",
    lines: [
      ["speaker", "Qualifiziert! Im Finale: der Neffe vom alten Heinz gegen Dennis Krämer. Acht Kilometer über den Pass."],
      ["dennis", "Letzte Chance für eine Wette. Wer verliert, putzt die Werkstatt des anderen. Plus Geld?"],
    ],
    choices: [
      { label: "Keine Wette", bet: 0, reply: "Nur die Ehre. Auch gut." },
      { label: "500 € Wette", bet: 500, reply: "500. Und du putzt." },
      { label: "1000 € Wette", bet: 1000, reply: "Tausend! Mein Vater wird mich lieben." },
    ],
  },
  rival5Won: {
    id: "rival5Won",
    lines: [
      ["speaker", "Was für ein Lauf! Der Alpenpass-Pokal geht nach Heimbach!"],
      ["dennis", "… Glückwunsch. Ehrlich. Mein Vater sagt, Heinz war genauso. Nervig gut."],
      ["kraemer", "Ihr Onkel hat mich hier vor dreißig Jahren geschlagen. Jetzt weiß ich, wie."],
      ["gerd", "Weißt du, was Heinz immer gesagt hat? Ein Auto ist nie fertig. Nur die Saison."],
      ["brief", "Epilog: Heinz' Werkstatt bleibt offen. Über dem Tor hängt jetzt ein vierter Pokal. Die nächste Saison beginnt im Frühjahr."],
    ],
  },
  rival5Lost: {
    id: "rival5Lost",
    lines: [
      ["dennis", "Der Berg gehört den Krämers. Wie immer."],
      ["gerd", "Noch nicht. Der Veranstalter gibt dir die Revanche. Reparieren, durchatmen, nochmal."],
    ],
  },
};

export interface Objective {
  id: string;
  title: string;
  /** What has to be done before (ids in `done`). */
  after?: string;
  /** Scene shown when it is done. */
  scene?: string;
  /** Paid in the garage (not by driving): the bank's arrears, €. */
  cost?: number;
}

export interface Chapter {
  n: number;
  title: string;
  /** Scene at the start of the chapter. */
  intro?: string;
  objectives: Objective[];
  /** Scenes after the rival race (the last objective). */
  won: string;
  lost: string;
}

export const CHAPTERS: Chapter[] = [
  {
    n: 1, title: "Die Schrottkarre", intro: "intro", won: "rivalWon", lost: "rivalLost",
    objectives: [
      { id: "tank1", title: "Zur Tankstelle fahren und volltanken", scene: "tanked" },
      { id: "job1", title: "Lieferauftrag für Gerd fahren", after: "tank1", scene: "jobbed" },
      { id: "drag1", title: "Freitagabend-Viertelmeile fahren", after: "job1", scene: "dragged" },
      { id: "rival1", title: "Dennis im Viertelmeilen-Duell schlagen", after: "drag1" },
    ],
  },
  {
    n: 2, title: "Die Passstraße", intro: "intro2", won: "rival2Won", lost: "rival2Lost",
    objectives: [
      { id: "test2", title: "Probefahrt im Autohaus Kemper", scene: "tested2" },
      { id: "hill2", title: "Bergrennen-Training am Alpenpass", after: "test2", scene: "hilled2" },
      { id: "rival2", title: "Dennis am Berg schlagen", after: "hill2" },
    ],
  },
  {
    n: 3, title: "Jeder Tropfen zählt", intro: "intro3", won: "rival3Won", lost: "rival3Lost",
    objectives: [
      { id: "eco3", title: "Spritspar-Pokal fahren", scene: "ecoed3" },
      { id: "rival3", title: "Dennis im Verbrauchsduell schlagen", after: "eco3" },
    ],
  },
  {
    n: 4, title: "Nightline", intro: "intro4", won: "rival4Won", lost: "rival4Lost",
    objectives: [
      { id: "job4", title: "Käse von der Alm liefern (bergab)", scene: "jobbed4" },
      { id: "bank4", title: "Rückstand bei der Bank zahlen", after: "job4", scene: "banked4", cost: 1500 },
      { id: "rival4", title: "Dennis im Vmax-Nachtduell schlagen", after: "bank4" },
    ],
  },
  {
    n: 5, title: "Alpenpass", intro: "intro5", won: "rival5Won", lost: "rival5Lost",
    objectives: [
      { id: "quali5", title: "Qualifikation im Regen: aufs Podium", scene: "qualied5" },
      { id: "rival5", title: "Saisonfinale am Alpenpass gewinnen", after: "quali5" },
    ],
  },
];
