// Karriere (#42): a career drive leaves the Sandbox's stored state (trip, tank, vehicle) as it was.
import { expect, test } from "bun:test";
import { sandboxSnapshot } from "../../src/ui/career-storage.ts";

function memStore() {
  const m = new Map<string, string>();
  return {
    m,
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

test("sandbox keys come back, career and settings keep the drive's changes", () => {
  const st = memStore();
  st.setItem("pruefzelle.tank", '{"levelL":40,"vehicle":"car-vw-golf7-gti"}');
  st.setItem("pruefzelle.settings", '{"layout":"pruefzelle"}');
  st.setItem("andere.app", "x");
  const restore = sandboxSnapshot(st);
  st.setItem("pruefzelle.tank", '{"levelL":4,"vehicle":"car-citroen-c1-10"}');
  st.setItem("pruefzelle.trip", "neu");
  st.setItem("pruefzelle.settings", '{"layout":"cockpit"}');
  st.setItem("pruefzelle.career", "{}");
  restore();
  expect(st.getItem("pruefzelle.tank")).toBe('{"levelL":40,"vehicle":"car-vw-golf7-gti"}');
  expect(st.getItem("pruefzelle.trip")).toBeNull();
  expect(st.getItem("pruefzelle.settings")).toBe('{"layout":"cockpit"}');
  expect(st.getItem("pruefzelle.career")).toBe("{}");
  expect(st.getItem("andere.app")).toBe("x");
});
