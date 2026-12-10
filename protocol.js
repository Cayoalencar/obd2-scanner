// Contrato BLE ESP32 -> celular: docs/protocolo-ble.md (little-endian, versão 1)
const VERSION = 1;
const uuid = (n) => `5c3a000${n}-9f1e-4b7a-8d2c-0e4f6a1b2c3d`;

export const SERVICE_UUID = uuid(0);
export const LIVE_UUID = uuid(1);
export const WEAR_UUID = uuid(2);
export const STATUS_UUID = uuid(3);
export const OIL_UUID = uuid(4);

const LIVE = { RPM: 1, SPEED: 2, COOLANT: 4, LOAD: 8, BATTERY: 16 };
const ELM_STATES = ['disconnected', 'connecting', 'initializing', 'ready'];

function check(view, size) {
  if (view.byteLength !== size) throw new Error(`tamanho ${view.byteLength}, esperado ${size}`);
  if (view.getUint8(0) !== VERSION) throw new Error(`versão ${view.getUint8(0)} não suportada`);
}

export function decodeLive(view) {
  check(view, 13);
  const valid = view.getUint8(5);
  const field = (bit, value) => (valid & bit ? value : null);
  return {
    uptimeMs: view.getUint32(1, true),
    rpm: field(LIVE.RPM, view.getUint16(6, true)),
    speedKmh: field(LIVE.SPEED, view.getUint8(8)),
    coolantC: field(LIVE.COOLANT, view.getUint8(9) - 40),
    loadPct: field(LIVE.LOAD, view.getUint8(10)),
    batteryV: field(LIVE.BATTERY, view.getUint16(11, true) / 1000),
  };
}

export function decodeWear(view) {
  check(view, 15);
  return {
    engineS: view.getUint32(1, true),
    starts: view.getUint16(5, true),
    idleS: view.getUint32(7, true),
    distanceM: view.getUint32(11, true),
  };
}

export function decodeStatus(view) {
  check(view, 6);
  return {
    elmState: ELM_STATES[view.getUint8(1)] ?? 'disconnected',
    obdProtocol: view.getUint8(2),
    sdOk: (view.getUint8(3) & 1) === 1,
    errorCount: view.getUint16(4, true),
  };
}

export function decodeOil(view) {
  check(view, 6);
  return {
    lifePct: view.getUint16(1, true) / 100,
    tripUsedPct: view.getUint16(3, true) / 100,
    tripColdPct: view.getUint8(5),
  };
}
