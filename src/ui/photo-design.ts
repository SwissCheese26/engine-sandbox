// "Eigenes Design aus Foto" (#158): the player picks a photo or screenshot of a real cluster (file or camera). It is
// analysed in the browser (layouts/photo-analysis.ts, no service, nothing uploaded); a review shows the photo next to a
// live preview of the derived design with every field editable. Saving stores only the derived design
// (custom-designs.ts), never the photo; the photo is never shown in the cockpit. Saved designs can be renamed and deleted.
import { deleteCustomDesign, loadCustomDesigns, newCustomId, putCustomDesign, renameCustomDesign } from "./custom-designs.ts";
import { CUSTOM_COLOR_KEYS, customTokens, type CustomDesign, type DialTheme } from "./layouts/designs.ts";
import { Dial, type DialScale } from "./layouts/dial.ts";
import { analysePhoto, checkPhotoFile } from "./layouts/photo-analysis.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const COLOR_LABEL: Record<(typeof CUSTOM_COLOR_KEYS)[number], string> = {
  housing: "Gehäuse", face: "Zifferblatt", ring: "Ring", light: "Ziffern und Striche", dim: "Nebenschrift", needle: "Zeiger", redline: "Roter Bereich",
};
const SCALES: DialScale[] = [
  { min: 0, max: 240, major: 20, minor: 10, caption: "km/h" },
  { min: 0, max: 8000, major: 1000, minor: 500, labelDiv: 1000, red: { from: 6500, to: 8000 }, caption: "1/min × 1000" },
  { min: 0, max: 100, major: 50, minor: 25, caption: "Tank %" },
];
const VALUES = [100, 3000, 60];
/** Long side of the analysed image: enough for colours and dial humps, small enough to be instant on a phone. */
const ANALYSE_PX = 96;

export class PhotoDesignDialog {
  readonly el: HTMLDialogElement;
  /** Called after a save (with the new id), rename or delete. */
  onChange: (selectId?: string) => void = () => {};
  private draft: CustomDesign | null = null;
  private dials: Dial[] = [];
  private photoUrl = "";
  /** Counts loads: a slow decode of an older picture must not overwrite a newer one. */
  private loadSeq = 0;

  constructor() {
    const d = document.createElement("dialog");
    d.className = "routepick photodesign";
    d.setAttribute("aria-labelledby", "photodesign-title");
    const sel = (k: string, label: string, opts: [string, string][]) =>
      `<label>${label} <select data-f="${k}">${opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>`;
    d.innerHTML = `
      <form method="dialog" class="routepick__form">
        <h2 id="photodesign-title" class="routepick__title">Eigenes Design aus Foto</h2>
        <p class="routepick__lead">Lade ein Foto oder einen Screenshot eines echten Kombiinstruments. Dein Browser liest daraus die Farben, Helligkeit und Kontrast und schätzt, wie viele große Rundinstrumente es hat. Daraus entsteht ein Design nah am Original, aber keine Pixelkopie: Skalen, Schriften, Logos und Marken werden nicht übernommen. Das Foto verlässt dein Gerät nicht und wird nicht gespeichert, nur das erzeugte Design.</p>
        <p class="photodesign__pick">
          <label class="btn btn--small">Bild wählen<input type="file" accept="image/*" data-in="file" class="sr-only" /></label>
          <label class="btn btn--small">Foto aufnehmen<input type="file" accept="image/*" capture="environment" data-in="camera" class="sr-only" /></label>
        </p>
        <p class="photodesign__status" data-out="status" role="status"></p>
        <div class="photodesign__review" data-out="review" hidden>
          <div class="photodesign__compare">
            <figure><img data-out="photo" alt="Dein Foto zum Vergleich" /><figcaption>Dein Foto (nur hier, wird nicht gespeichert)</figcaption></figure>
            <figure><div class="photodesign__ck" data-out="preview"></div><figcaption>Erzeugtes Design</figcaption></figure>
          </div>
          <p class="photodesign__facts" data-out="facts"></p>
          <div class="photodesign__fields">
            <label class="photodesign__name">Name <input type="text" data-f="name" maxlength="40" /></label>
            ${CUSTOM_COLOR_KEYS.map((k) => `<label class="photodesign__color"><input type="color" data-c="${k}" /> ${COLOR_LABEL[k]}</label>`).join("")}
            ${sel("dials", "Rundinstrumente", [["1", "1 (Tacho)"], ["2", "2 (Tacho und Drehzahl)"], ["3", "3 (plus große Zusatzuhren)"]])}
            ${sel("needle", "Zeiger", [["taper", "Spitz zulaufend"], ["tip", "Mit farbiger Spitze"], ["bar", "Balken"]])}
            ${sel("ring", "Ring", [["alu", "Alu"], ["chrome", "Chrom"], ["tunnel", "Röhre"], ["none", "Keiner"]])}
            ${sel("numeralWeight", "Ziffern", [["400", "Normal"], ["500", "Mittel"], ["600", "Halbfett"], ["700", "Fett"]])}
            <label>Leuchten <input type="range" min="0" max="12" step="1" data-f="glow" /></label>
          </div>
        </div>
        <section class="photodesign__saved" data-out="saved-wrap">
          <h3>Gespeicherte eigene Designs</h3>
          <ul data-out="saved"></ul>
        </section>
        <div class="routepick__foot">
          <button type="submit" class="btn btn--small" value="">Schließen</button>
          <button type="button" class="btn btn--small btn--primary" data-action="save" disabled>Speichern und anzeigen</button>
        </div>
      </form>`;
    this.el = d;
    for (const k of ["file", "camera"]) {
      d.querySelector<HTMLInputElement>(`[data-in=${k}]`)!.addEventListener("change", (e) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) void this.load(f);
        (e.target as HTMLInputElement).value = "";
      });
    }
    d.querySelector(".photodesign__fields")!.addEventListener("input", () => this.readFields());
    d.querySelector("[data-action=save]")!.addEventListener("click", () => this.save());
    d.querySelector("[data-out=saved]")!.addEventListener("change", (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.rename) {
        renameCustomDesign(t.dataset.rename, t.value.trim().slice(0, 40) || "Eigenes Design");
        this.onChange();
      }
    });
    d.querySelector("[data-out=saved]")!.addEventListener("click", (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>("[data-delete]")?.dataset.delete;
      if (!id) return;
      deleteCustomDesign(id);
      this.renderSaved();
      this.onChange();
    });
    d.addEventListener("close", () => {
      if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
      this.photoUrl = "";
      this.q<HTMLImageElement>("photo").removeAttribute("src");
    });
  }

  private q<T extends HTMLElement>(k: string): T {
    return this.el.querySelector<T>(`[data-out=${k}]`)!;
  }

  open() {
    if (!this.el.isConnected) document.body.append(this.el);
    this.renderSaved();
    if (typeof this.el.showModal === "function") this.el.showModal();
    else this.el.setAttribute("open", "");
  }

  private renderSaved() {
    const list = loadCustomDesigns();
    this.q("saved-wrap").hidden = !list.length;
    this.q("saved").innerHTML = list.map((d) => `
      <li><label><span class="sr-only">Name von </span><input type="text" maxlength="40" value="${esc(d.name)}" data-rename="${d.id}" /></label>
        <button type="button" class="btn btn--small" data-delete="${d.id}">Löschen<span class="sr-only"> (${esc(d.name)})</span></button></li>`).join("");
  }

  /** Decodes the picture, draws it small onto a canvas and analyses the pixels. */
  async load(file: Blob) {
    const status = this.q("status");
    const seq = ++this.loadSeq;
    const bad = checkPhotoFile(file);
    if (bad) {
      status.textContent = bad === "size" ? "Das Bild ist zu groß (höchstens 20 MB)." : "Das ist kein Bild. Wähle ein Foto oder einen Screenshot (JPEG, PNG, WebP).";
      return;
    }
    status.textContent = "Foto wird ausgewertet …";
    try {
      // decoded small right away (memory on phones); browsers without the resize option decode in full
      let bmp: ImageBitmap;
      try {
        bmp = await createImageBitmap(file, { resizeWidth: ANALYSE_PX, resizeQuality: "medium" });
      } catch (e) {
        if (!(e instanceof TypeError)) throw e;
        bmp = await createImageBitmap(file);
      }
      if (seq !== this.loadSeq) {
        bmp.close();
        return;
      }
      const k = ANALYSE_PX / Math.max(bmp.width, bmp.height);
      const w = Math.max(1, Math.round(bmp.width * Math.min(1, k)));
      const h = Math.max(1, Math.round(bmp.height * Math.min(1, k)));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      const a = analysePhoto(g.getImageData(0, 0, w, h));
      if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
      this.photoUrl = URL.createObjectURL(file);
      this.q<HTMLImageElement>("photo").src = this.photoUrl;
      this.draft = { id: newCustomId(), name: `Eigenes Design ${loadCustomDesigns().length + 1}`, dials: a.dials, colors: a.colors, dial: a.dial };
      this.q("facts").textContent = `Erkannt: Helligkeit ${Math.round(a.brightness * 100)} %, Kontrast ${Math.round(a.contrast * 100)} %, ${a.dials} große${a.dials === 1 ? "s" : ""} Rundinstrument${a.dials === 1 ? "" : "e"} (geschätzt), ${a.palette.length} Hauptfarben. Prüfe die Werte und passe sie an.`;
      status.textContent = "";
      this.writeFields();
      this.q("review").hidden = false;
      this.el.querySelector<HTMLButtonElement>("[data-action=save]")!.disabled = false;
      this.renderPreview();
    } catch {
      if (seq === this.loadSeq) status.textContent = "Das Bild ließ sich nicht lesen (beschädigt oder unbekanntes Format). Versuche ein JPEG oder PNG.";
    }
  }

  private writeFields() {
    const d = this.draft!;
    const f = (k: string) => this.el.querySelector<HTMLInputElement>(`[data-f=${k}]`)!;
    f("name").value = d.name;
    for (const k of CUSTOM_COLOR_KEYS) this.el.querySelector<HTMLInputElement>(`[data-c=${k}]`)!.value = d.colors[k];
    f("dials").value = String(d.dials);
    f("needle").value = d.dial.needle;
    f("ring").value = d.dial.ring;
    f("numeralWeight").value = String(Math.min(700, Math.max(400, d.dial.numeralWeight)));
    f("glow").value = String(d.dial.glow);
  }

  private readFields() {
    if (!this.draft) return;
    const f = (k: string) => this.el.querySelector<HTMLInputElement>(`[data-f=${k}]`)!.value;
    const colors = { ...this.draft.colors };
    for (const k of CUSTOM_COLOR_KEYS) colors[k] = this.el.querySelector<HTMLInputElement>(`[data-c=${k}]`)!.value;
    this.draft = {
      ...this.draft,
      name: f("name").trim().slice(0, 40) || "Eigenes Design",
      dials: Number(f("dials")) as 1 | 2 | 3,
      colors,
      dial: { ...this.draft.dial, needle: f("needle") as DialTheme["needle"], ring: f("ring") as DialTheme["ring"], numeralWeight: Number(f("numeralWeight")), glow: Number(f("glow")) },
    };
    this.renderPreview();
  }

  /** Live preview: the design's tokens on a small housing with 1–3 dials drawn by the cockpit's own Dial. */
  private renderPreview() {
    const d = this.draft!;
    const box = this.q("preview");
    for (const [k, v] of Object.entries(customTokens(d.colors))) box.style.setProperty(k, v);
    box.dataset.dials = String(d.dials);
    if (this.dials.length !== d.dials) {
      this.dials = SCALES.slice(0, d.dials).map((s) => new Dial(s, { label: "Vorschau", theme: d.dial }));
      box.replaceChildren(...this.dials.map((x) => x.canvas));
    }
    requestAnimationFrame(() => this.dials.forEach((x, i) => {
      x.setTheme(d.dial);
      x.invalidate();
      x.set(VALUES[i]!, 0);
      x.draw(true);
    }));
  }

  private save() {
    if (!this.draft) return;
    this.readFields();
    if (!putCustomDesign(this.draft)) {
      this.q("status").textContent = "Es passen höchstens 12 eigene Designs. Lösche erst eines.";
      return;
    }
    const id = this.draft.id;
    this.draft = null;
    this.q("review").hidden = true;
    this.el.querySelector<HTMLButtonElement>("[data-action=save]")!.disabled = true;
    this.el.close("");
    this.onChange(id);
  }
}
