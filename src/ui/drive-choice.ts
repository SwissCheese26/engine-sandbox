// "Antrieb" choice (issue #154): any library engine, any own engine (Engine Builder) or any electric drive (library EV
// drives as delivered or as set in the E-Tuner) into any vehicle. The choice is a string id, stored per vehicle:
//   "" = factory drive · an engine id (library or "my-…") · "ev:<car id>" · "evt:<car id>" (that car's E-Tuner setup)
//   · "hy:<car id>" (a library hybrid drive, #157) · "mild" / "rex" (the vehicle's own engine with the 48 V kit or as
//   range extender, #157).
import { gameStorage } from "./game-storage.ts";
import type { DriveSpec, VehicleKind } from "../core/index.ts";
import { driveMassKg, engineDrive, factoryDrive, mildHybridDrive, rangeExtenderDrive, withDrive } from "../data/drive-swap.ts";
import { ENGINE_LIBRARY } from "../data/engine-library.ts";
import { tuneEv } from "../data/ev-tuning.ts";
import { VEHICLE_LIBRARY, type LibraryCar } from "../data/vehicle-library.ts";
import { clearEvTuning, loadEvTuning } from "./ev-tuning-store.ts";
import { clearCustom, type Store as FullStore } from "./vehicle-custom.ts";
import { loadMyEngines, resolveEngine } from "./my-engines.ts";
import { carItem, engineItem, groupsHtml, pickGroups, type PickClass, type PickItem } from "./pick-list.ts";

export const DRIVE_KEY = "pruefzelle.drive";

const EV_CARS = () => VEHICLE_LIBRARY.filter((c) => c.setup.ev && !c.setup.hybrid);
const HY_CARS = () => VEHICLE_LIBRARY.filter((c) => c.setup.hybrid);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The drive behind an id; null when it does not exist (any more). `engineId`: the engine to put on the bench. */
export function resolveDrive(id: string, kind: VehicleKind = "car"): { spec: DriveSpec; engineId: string | null } | null {
  const hy = /^hy:(.+)$/.exec(id);
  if (hy) {
    const donor = HY_CARS().find((c) => c.id === hy[1]);
    return donor ? { spec: factoryDrive(donor), engineId: donor.engineId } : null;
  }
  const m = /^(evt?):(.+)$/.exec(id);
  if (m) {
    const donor = EV_CARS().find((c) => c.id === m[2]);
    if (!donor) return null;
    const base = factoryDrive(donor);
    if (m[1] === "ev") return { spec: base, engineId: null };
    const stored = loadEvTuning(donor);
    if (!stored) return null;
    const t = tuneEv(donor.setup.ev!, stored, donor.setup.vehicle.wheelRadiusM);
    // deltaKg counts the motor/pack change too; driveMassKg already has it from the tuned config
    const extraKg = t.deltaKg - (driveMassKg({ ev: t.ev }) - driveMassKg(base));
    return { spec: { ev: t.ev, extraKg }, engineId: null };
  }
  const cfg = resolveEngine(id);
  return cfg ? { spec: engineDrive(cfg, kind), engineId: id } : null;
}

/**
 * The vehicle as it drives with that drive: the library car itself for "" (or an unknown drive), else a copy with the
 * swapped setup, the drive's engine and an own id (the E-Tuner stores its setup per vehicle and drive).
 */
export function carWithDrive(car: LibraryCar, id: string): LibraryCar {
  // the vehicle's own combustion engine as 48 V mild hybrid or range extender (#157)
  const kit = id === "mild" ? mildHybridDrive : id === "rex" ? rangeExtenderDrive : null;
  const own = kit && !car.setup.ev ? kit(factoryDrive(car)) : null;
  const d = own ? { spec: own, engineId: car.engineId } : id && !kit ? resolveDrive(id, car.setup.kind ?? "car") : null;
  if (!d) return car;
  return { ...car, id: `${car.id}@${id}`, engineId: d.engineId ?? "", setup: withDrive(car, d.spec) };
}

/** Entries of the Antrieb list (#153): own engines, hybrid kits and drives, electric drives, library engines. */
export function driveItems(factoryLabel: string | null = "Werksantrieb"): PickItem[] {
  const kit = (id: string, label: string): PickItem => ({ id, label, brand: "Umbau mit dem eigenen Motor", cls: "hybrid" });
  return [
    ...loadMyEngines().map((e): PickItem => ({ id: e.id, label: e.name, brand: "", cls: "car", mine: true })),
    // shortcut: own vehicles (wizard, factoryLabel null) get no hybrid drive yet – their setup has no hybrid path
    ...(factoryLabel === null ? [] : [kit("mild", "48-V-Mildhybrid mit dem eigenen Motor"), kit("rex", "Range Extender: eigener Motor lädt, E-Antrieb (i3-Klasse)"), ...HY_CARS().map((c) => carItem(c, `Hybrid: ${c.name}`, `hy:${c.id}`))]),
    ...EV_CARS().flatMap((c) => [carItem(c, `Elektro: ${c.name}`, `ev:${c.id}`), ...(loadEvTuning(c) ? [carItem(c, `Elektro: ${c.name} (E-Tuner)`, `evt:${c.id}`)] : [])]),
    ...ENGINE_LIBRARY.map(engineItem),
  ];
}

/** <option>s of the Antrieb select: factory (unless null), then own engines and the brands A–Z, filtered by search and class. */
export function driveOptionsHtml(factoryLabel: string | null = "Werksantrieb", query = "", cls: PickClass | "" = ""): string {
  return (factoryLabel === null ? "" : `<option value="">${esc(factoryLabel)}</option>`) + groupsHtml(pickGroups(driveItems(factoryLabel), query, cls, "Eigene Motoren"));
}

type Store = Pick<Storage, "getItem" | "setItem">;
function store(): Store | null {
  try {
    return gameStorage();
  } catch {
    return null;
  }
}
function readAll(st: Store | null): Record<string, string> {
  try {
    const r = JSON.parse(st?.getItem(DRIVE_KEY) ?? "{}") as unknown;
    return r && typeof r === "object" && !Array.isArray(r) ? (r as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/**
 * "Auf Werkszustand" (#154 review): forgets everything stored for one vehicle: own changes, the drive choice and the
 * E-Tuner setups (of the factory drive and of a swapped-in one). Empty ids (own vehicles without one) are skipped.
 */
export function forgetVehicle(key: string, tuningIds: string[], st: FullStore | null = store() as FullStore | null) {
  clearCustom(key, st);
  saveDriveChoice(key, "", st);
  for (const id of new Set(tuningIds)) if (id) clearEvTuning(id, st);
}

/** Stored drive of a vehicle ("" = factory). */
export function loadDriveChoice(key: string, st: Store | null = store()): string {
  const v = readAll(st)[key];
  return typeof v === "string" ? v : "";
}

export function saveDriveChoice(key: string, id: string, st: Store | null = store()) {
  const all = readAll(st);
  if (id) all[key] = id;
  else delete all[key];
  try {
    st?.setItem(DRIVE_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable: lasts for this visit */
  }
}
