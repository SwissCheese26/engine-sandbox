/**
 * Part condition (issue #191, career #42): a worn part acts on the physics. Condition 0 … 1 (1 = new). Every factor
 * is exactly 1 at condition 1, so library and sandbox cars (always new) drive as before. With the realism level
 * "off" the simulator and the drivetrain ignore the condition. Honest, simple models: docs/research/vehicle.md §14.
 */

const c01 = (c: number) => (Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 1);

/**
 * Worn rings and valves leak (blow-by): the compression falls (healthy petrol 12–14 bar, worn ≤ 9 bar in the
 * compression test, −25 … −35 %) and the indicated work with it. Modelled as the share of indicated work that is
 * lost: up to 20 % for a worn-out engine (vehicle.md §14.1). Friction stays, so the brake torque falls more.
 */
export function compressionLoss(condition: number): number {
  return 0.2 * (1 - c01(condition));
}

/**
 * Clutch torque capacity, Nm: T = μ·F·r_m·z (LuK clutch handbook). New clutches are sized ≈ 1,6 × peak torque; a
 * worn lining loses clamp force (diaphragm spring past its design point) and glazes (μ 0,35 → 0,25), so a worn-out
 * clutch carries ≈ 0,6 × peak torque and slips under high torque (vehicle.md §14.2). Linear from the drivetrain's
 * own capacity (new) to that, so the capacity has no jump at 100 %.
 */
export function clutchCapacityNm(newNm: number, peakNm: number, condition: number): number {
  const c = c01(condition);
  return newNm - (newNm - 0.6 * peakNm) * (1 - c);
}

/**
 * Worn tread: dry grip −12 % for a worn-out, aged tyre (hardened rubber, vehicle.md §14.3), and the carcass damage
 * of the heat model (#144) grows up to 4 × as fast (thin tread, aged rubber, earlier reversion and blowout).
 */
export function tyreGripShare(condition: number): number {
  return 1 - 0.12 * (1 - c01(condition));
}

export function tyreDamageScale(condition: number): number {
  return 1 + 3 * (1 - c01(condition));
}

/**
 * Brake effect of worn pads and discs (vehicle.md §14.4): cold −20 % for worn-out, glazed pads (μ 0,4 → 0,32), and
 * fade with the disc temperature from 250 °C to 550 °C, up to −60 % more for worn-out parts (thin pads, less disc
 * mass; Breuer/Bill, Bremsenhandbuch, "Fading"). New brakes are taken as fade-free in this model.
 * shortcut: new brakes never fade, upgrade with a pad-specific μ(T) curve when the brake team models it.
 */
export function brakeShare(condition: number, discC: number): number {
  const heat = Math.min(1, Math.max(0, (discC - 250) / 300));
  return 1 - (1 - c01(condition)) * (0.2 + 0.6 * heat);
}

/**
 * Lumped disc temperature, one step: brake power heats the discs (≈ 1,5 % of the vehicle mass, cast iron 460 J/(kg·K),
 * worn discs and pads down to 60 % of it), Newton cooling with τ ≈ 150 s at standstill, ≈ 55 s at 100 km/h
 * (Limpert, Brake Design and Safety, ch. 3: disc temperature).
 */
export function stepDiscC(discC: number, dt: number, brakePowerW: number, vehicleKg: number, speedMs: number, ambientC: number, condition: number): number {
  const heatCap = 0.015 * vehicleKg * 460 * (0.6 + 0.4 * c01(condition));
  const tau = 150 / (1 + Math.abs(speedMs) / 15);
  const T = discC + (Math.max(0, brakePowerW) / Math.max(1, heatCap)) * dt;
  return ambientC + (T - ambientC) * Math.exp(-dt / tau);
}
