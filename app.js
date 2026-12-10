// Painel: conecta ao Scanner-402 por Web Bluetooth e mostra os pacotes do contrato.
import {
  SERVICE_UUID, LIVE_UUID, WEAR_UUID, STATUS_UUID, OIL_UUID,
  decodeLive, decodeWear, decodeStatus, decodeOil,
} from './protocol.js';

const STALE_MS = 3000;        // sem pacote live por mais que isso: valores esmaecidos
const RECONNECT_TRIES = 5;

const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat('pt-BR');
const fmtPct = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const fmt1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
let device = null;
let lastLive = 0;
let wakeLock = null;

function setStatus(level, text) {
  const icons = { off: '○', warning: '◐', good: '●', critical: '✕' };
  $('status').dataset.level = level;
  $('status').querySelector('.icon').textContent = icons[level];
  $('status-text').textContent = text;
}

const show = (id, value, format = fmt) => { $(id).textContent = value === null ? '—' : format.format(value); };

function duration(s) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : m > 0 ? `${m} min ${s % 60} s` : `${s} s`;
}

function onLive(event) {
  const live = decodeLive(event.target.value);
  show('rpm', live.rpm);
  show('speed', live.speedKmh);
  show('coolant', live.coolantC);
  show('load', live.loadPct);
  show('battery', live.batteryV, fmt1);
  lastLive = Date.now();
  $('panel').dataset.stale = 'false';
}

function onWear(view) {
  const wear = decodeWear(view);
  $('engine').textContent = duration(wear.engineS);
  $('starts').textContent = fmt.format(wear.starts);
  $('idle').textContent = duration(wear.idleS);
  $('distance').textContent = wear.distanceM >= 1000
    ? `${fmt1.format(wear.distanceM / 1000)} km` : `${fmt.format(wear.distanceM)} m`;
}

function onOil(view) {
  const oil = decodeOil(view);
  $('oil-life').textContent = fmtPct.format(oil.lifePct);
  $('oil-trip').textContent = fmtPct.format(oil.tripUsedPct);
  $('oil-cold').textContent = fmt.format(oil.tripColdPct);
  const alert = oil.lifePct <= 10 ? ['critical', '✕', 'Trocar o óleo']
    : oil.lifePct <= 25 ? ['warning', '◐', 'Troca próxima'] : null;
  $('oil-alert').hidden = !alert;
  if (alert) {
    $('oil-alert').dataset.level = alert[0];
    $('oil-alert').querySelector('.icon').textContent = alert[1];
    $('oil-alert').querySelector('.text').textContent = alert[2];
  }
}

function onStatus(view) {
  const s = decodeStatus(view);
  const states = {
    disconnected: ['critical', 'Scanner conectado, adaptador OBD2 desligado'],
    connecting: ['warning', 'Procurando o adaptador OBD2…'],
    initializing: ['warning', 'Falando com o carro…'],
    ready: ['good', 'Lendo o carro'],
  };
  setStatus(...states[s.elmState]);
  $('details').textContent = s.elmState === 'ready'
    ? `Protocolo OBD ${s.obdProtocol} · ${fmt.format(s.errorCount)} leituras perdidas desde que o scanner ligou` : '';
}

async function subscribe(service, uuid, handler) {
  const chr = await service.getCharacteristic(uuid);
  chr.addEventListener('characteristicvaluechanged', handler);
  await chr.startNotifications();
  return chr;
}

async function connectGatt() {
  setStatus('warning', 'Conectando ao Scanner-402…');
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(SERVICE_UUID);
  await subscribe(service, LIVE_UUID, onLive);
  const wear = await subscribe(service, WEAR_UUID, (e) => onWear(e.target.value));
  const status = await subscribe(service, STATUS_UUID, (e) => onStatus(e.target.value));
  onWear(await wear.readValue());
  onStatus(await status.readValue());
  try {
    const oil = await subscribe(service, OIL_UUID, (e) => onOil(e.target.value));
    onOil(await oil.readValue());
  } catch {
    $('oil-section').hidden = true; // firmware anterior à vida do óleo
  }
  $('connect').hidden = true;
  keepScreenOn();
}

async function onDisconnected() {
  $('panel').dataset.stale = 'true';
  for (let i = 1; i <= RECONNECT_TRIES; i++) {
    setStatus('warning', `Conexão perdida, tentando de novo (${i}/${RECONNECT_TRIES})…`);
    try {
      await connectGatt();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  setStatus('critical', 'Sem conexão com o Scanner-402');
  $('connect').textContent = 'Reconectar';
  $('connect').hidden = false;
}

async function keepScreenOn() {
  try {
    wakeLock ??= await navigator.wakeLock?.request('screen');
  } catch { /* sem permissão: a tela apaga normalmente */ }
}

async function connect() {
  try {
    if (!device) {
      device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE_UUID] }] });
      device.addEventListener('gattserverdisconnected', onDisconnected);
    }
    await connectGatt();
  } catch (err) {
    if (err.name === 'NotFoundError') { setStatus('off', 'Desconectado'); return; } // usuário cancelou
    setStatus('critical', `Falha ao conectar: ${err.message}`);
  }
}

if (!navigator.bluetooth) {
  $('connect').hidden = true;
  $('unsupported').hidden = false;
} else {
  $('connect').addEventListener('click', connect);
}

setInterval(() => {
  if (lastLive && Date.now() - lastLive > STALE_MS) $('panel').dataset.stale = 'true';
}, 1000);

document.addEventListener('visibilitychange', () => {
  wakeLock = null; // o navegador solta a trava ao sair da aba
  if (document.visibilityState === 'visible' && device?.gatt.connected) keepScreenOn();
});
