// Search, class filter and brand grouping for every list where a vehicle or an engine is picked (#153): the vehicle
// panel, the Sandbox wizard, the engine lists and the drive-swap list. The lists stay plain <select>s / radio lists;
// this module only decides which entries show and in which groups (own entries first, then brand A–Z, model A–Z).
import { isCommercialKind, isMotorcycleKind } from "../core/index.ts";
import { ENGINE_LIBRARY, type LibraryEngine } from "../data/engine-library.ts";
import type { LibraryCar } from "../data/vehicle-library.ts";

export type PickClass = "car" | "commercial" | "bike" | "ev" | "hybrid";
export const PICK_CLASS_LABEL: Record<PickClass, string> = { car: "Auto", commercial: "Lkw & Bus", bike: "Motorrad", ev: "Elektro", hybrid: "Hybrid" };

export interface PickItem {
  id: string;
  label: string;
  brand: string;
  cls: PickClass;
  /** Engine name, searched too. */
  engine?: string;
  /** Own vehicle / own engine: listed first, in its own group. */
  mine?: boolean;
}
export interface PickGroup {
  label: string;
  items: PickItem[];
}

/** Lower case without accents ("Citroën" = "citroen"), so a search ignores case and diacritics. */
export const fold = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const NO_BRAND = "Sonstige";
const de = new Intl.Collator("de", { sensitivity: "base", numeric: true });

/** The model: the name without a leading brand ("VW Golf 7 GTI" → "Golf 7 GTI"). */
export function modelOf(label: string, brand: string): string {
  return brand && fold(label).startsWith(fold(brand)) ? label.slice(brand.length).replace(/^[\s\-–:]+/, "") || label : label;
}

/** Every word of the query must occur in name, brand, model or engine. */
export function pickMatches(it: PickItem, query: string, cls: PickClass | "" = ""): boolean {
  if (cls && !it.mine && it.cls !== cls) return false;
  const hay = fold(`${it.label} ${it.brand} ${modelOf(it.label, it.brand)} ${it.engine ?? ""}`);
  return fold(query).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** Own entries first (group `mineLabel`), then one group per brand A–Z with the models A–Z (numbers in order). */
export function pickGroups(items: PickItem[], query = "", cls: PickClass | "" = "", mineLabel = "Eigene"): PickGroup[] {
  const hits = items.filter((i) => pickMatches(i, query, cls));
  const byBrand = new Map<string, PickItem[]>();
  for (const i of hits.filter((x) => !x.mine)) byBrand.set(i.brand || NO_BRAND, [...(byBrand.get(i.brand || NO_BRAND) ?? []), i]);
  const mine = hits.filter((i) => i.mine);
  return [
    ...(mine.length ? [{ label: mineLabel, items: mine }] : []),
    ...[...byBrand.keys()].sort(de.compare).map((brand) => ({
      label: brand,
      items: byBrand.get(brand)!.sort((a, b) => de.compare(modelOf(a.label, brand), modelOf(b.label, brand))),
    })),
  ];
}

export const groupsHtml = (groups: PickGroup[]): string =>
  groups.map((g) => `<optgroup label="${esc(g.label)}">${g.items.map((i) => `<option value="${esc(i.id)}">${esc(i.label)}</option>`).join("")}</optgroup>`).join("");

export function vehicleClass(c: LibraryCar): PickClass {
  const k = c.setup.kind ?? "car";
  return c.setup.hybrid ? "hybrid" : c.setup.ev ? "ev" : isMotorcycleKind(k) ? "bike" : isCommercialKind(k) ? "commercial" : "car";
}

const engineName = (id: string) => ENGINE_LIBRARY.find((e) => e.config.id === id)?.config.name;

export const carItem = (c: LibraryCar, label = c.name, id = c.id): PickItem => ({ id, label, brand: c.maker, cls: vehicleClass(c), engine: engineName(c.engineId) });

export const engineClass = (e: LibraryEngine): PickClass => (e.category === "motorcycle" ? "bike" : e.category === "commercial" ? "commercial" : "car");
export const engineItem = (e: LibraryEngine): PickItem => ({ id: e.config.id, label: `${e.config.name}${e.cars ? ` – ${e.cars}` : ""}`, brand: e.maker, cls: engineClass(e), engine: e.config.name });

export interface Picker {
  refresh(): void;
}

/**
 * Puts a search field and class tabs above a <select>. `render(query, cls)` returns the <option>/<optgroup> HTML; the
 * chosen value survives a refresh when it is still listed (`keep`: also when filtered out, as its own entry).
 */
export function attachPicker(sel: HTMLSelectElement, render: (query: string, cls: PickClass | "") => string, opts: { classes?: PickClass[]; keep?: boolean } = {}): Picker {
  let query = "";
  let cls: PickClass | "" = "";
  const box = document.createElement("div");
  box.className = "pick";
  const q = document.createElement("input");
  q.type = "search";
  q.className = "pick__q";
  q.placeholder = "Suchen: Name, Marke, Modell, Motor";
  q.setAttribute("aria-label", "Suchen nach Name, Marke, Modell oder Motor");
  box.append(q);
  const tabs = document.createElement("div");
  tabs.className = "pick__tabs";
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Klasse");
  const tabBtns = (["", ...(opts.classes ?? [])] as (PickClass | "")[]).map((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pick__tab";
    b.textContent = c ? PICK_CLASS_LABEL[c] : "Alle";
    b.addEventListener("click", () => {
      cls = c;
      refresh();
    });
    return b;
  });
  if (opts.classes?.length) {
    tabs.append(...tabBtns);
    box.append(tabs);
  }
  (sel.closest("label") ?? sel).before(box);
  const refresh = () => {
    const prev = sel.value;
    const prevText = sel.selectedOptions[0]?.textContent ?? "";
    sel.innerHTML = render(query, cls);
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    else if (opts.keep && prev) {
      sel.insertAdjacentHTML("afterbegin", `<option value="${esc(prev)}">${esc(prevText)}</option>`);
      sel.value = prev;
    }
    tabBtns.forEach((b, i) => b.setAttribute("aria-pressed", String((["", ...(opts.classes ?? [])] as (PickClass | "")[])[i] === cls)));
  };
  q.addEventListener("input", () => {
    query = q.value;
    refresh();
  });
  refresh();
  return { refresh };
}
