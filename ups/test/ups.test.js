import test from 'node:test';
import assert from 'node:assert/strict';
import { createMonitor } from '../backend/monitor.js';
import { validatePlan, checkPlan } from '../backend/plan.js';
import { fromNut, fromSnmp } from '../backend/sources.js';
import * as S from '../backend/store.js';

function fakeDb() {
  const cols = new Map();
  const collection = (name) => {
    const docs = cols.get(name) ?? cols.set(name, []).get(name);
    const match = (d, f) => Object.entries(f).every(([k, v]) => d[k] === v);
    return {
      findOne: async (f) => structuredClone(docs.find((d) => match(d, f)) ?? null),
      updateOne: async (f, { $set }) => {
        const d = docs.find((x) => match(x, f));
        if (d) Object.assign(d, structuredClone($set)); else docs.push(structuredClone({ ...f, ...$set }));
      },
      find: (f) => ({ toArray: async () => structuredClone(docs.filter((d) => match(d, f))) }),
    };
  };
  return { forInstance: (id) => ({ collection: (n) => collection(`${id}:${n}`) }) };
}

const ADMIN = { userId: 'u1', username: 'root' };
const PLAN = () => ({
  triggers: { onBatterySec: 60, runtimeBelowSec: null, chargeBelow: null, lowBattery: true },
  wake: { enabled: true, minCharge: 30, stableSec: 60 },
  steps: [
    { id: 'guests', timeoutSec: 120, targets: [{ id: 'g', kind: 'proxmox-guest', instanceId: 'px', node: 'pve', guestType: 'qemu', vmid: 100, label: 'vm' }] },
    { id: 'hosts', timeoutSec: 120, targets: [{ id: 'n', kind: 'proxmox-node', instanceId: 'px', node: 'pve', label: 'pve', ip: '192.168.1.10', scannerInstanceId: 'sc' }] },
  ],
});

/** Monde simulé : horloge, secteur, machines et appels d'outils. */
async function setup({ armed = true, plan = PLAN(), admin = true } = {}) {
  const world = { now: 1_000_000, power: true, down: false, charge: 100, guest: 'running', node: true, calls: [], events: [], fail: {} };
  const ctx = {
    db: fakeDb(),
    events: { emit: (type, payload) => world.events.push({ type, payload }) },
    users: { resolve: async () => ({ isActive: true, role: admin ? 'admin' : 'operator' }) },
    connectors: { net: { ping: async () => ({ alive: world.node }) } },
    mcp: {
      precheck: async (name) => (world.fail[name] ? { ok: false, message: 'nope' } : { ok: true }),
      callTool: async (name, args, principal) => {
        if (name === 'proxmox_ve_list_guests') return { found: true, value: { guests: [{ vmid: 100, type: 'qemu', status: world.guest }] } };
        world.calls.push([name, args.action ?? null, principal]);
        if (world.fail[name]) return { found: true, isError: true, message: world.fail[name] };
        if (name === 'proxmox_ve_guest_power') world.guest = args.action === 'start' ? 'running' : 'stopped';
        if (name === 'proxmox_ve_node_power') world.node = false;
        if (name === 'network_scanner_wake_host') world.node = true;
        return { found: true, value: {} };
      },
    },
  };
  const read = async () => {
    if (world.down) throw Object.assign(new Error('x'), { code: 'CONNECT' });
    return { onBattery: !world.power, lowBattery: false, replaceBattery: false, charge: world.charge, runtimeSec: 3000, load: 20, model: 'T' };
  };
  const instance = { id: 'i1', config: {} };
  await S.savePlan(ctx, 'i1', { ...validatePlan(plan), armed, armedBy: armed ? ADMIN : null });
  let monitor = createMonitor(ctx, { now: () => world.now, read });
  return {
    world, ctx, instance,
    tick: async (sec = 10) => { world.now += sec * 1000; return monitor.check(instance); },
    status: () => monitor.status('i1'),
    restart: () => { monitor = createMonitor(ctx, { now: () => world.now, read }); },
    monitor: () => monitor,
    names: () => world.calls.map((c) => `${c[0]}${c[1] ? `:${c[1]}` : ''}`),
  };
}

test('coupure puis retour : arrêt ordonné, puis rallumage dans l\'ordre inverse', async () => {
  const s = await setup();
  await s.tick();
  s.world.power = false;
  for (let i = 0; i < 6; i++) await s.tick();
  assert.deepEqual(s.names(), []);
  await s.tick(); // 60 s sur batterie
  for (let i = 0; i < 4; i++) await s.tick();
  assert.deepEqual(s.names(), ['proxmox_ve_guest_power:shutdown', 'proxmox_ve_node_power:shutdown']);
  assert.equal((await s.status()).run.phase, 'waiting');
  assert.deepEqual(s.world.calls[0][2].modules.includes('proxmox-ve'), true);
  s.world.power = true;
  for (let i = 0; i < 6; i++) await s.tick();
  assert.equal(s.names().length, 2, 'secteur pas encore stable');
  for (let i = 0; i < 6; i++) await s.tick();
  assert.deepEqual(s.names().slice(2), ['network_scanner_wake_host', 'proxmox_ve_guest_power:start']);
  assert.equal((await s.status()).run.phase, 'done');
});

test('plan désarmé : la séquence est simulée, aucun appel', async () => {
  const s = await setup({ armed: false });
  s.world.power = false;
  for (let i = 0; i < 15; i++) await s.tick();
  assert.deepEqual(s.names(), []);
  assert.equal((await s.status()).run.simulate, true);
});

test('administrateur déchu : simulation au lieu de l\'arrêt', async () => {
  const s = await setup({ admin: false });
  s.world.power = false;
  for (let i = 0; i < 15; i++) await s.tick();
  assert.deepEqual(s.names(), []);
});

test('communication perdue sur secteur : alerte seule ; sur batterie : le compte à rebours continue', async () => {
  const a = await setup();
  await a.tick();
  a.world.down = true;
  for (let i = 0; i < 20; i++) await a.tick();
  assert.deepEqual(a.names(), []);
  assert.equal(a.world.events.filter((e) => e.type === 'ups.comm-lost').length, 1);
  const b = await setup();
  b.world.power = false;
  await b.tick();
  b.world.down = true;
  for (let i = 0; i < 12; i++) await b.tick();
  assert.equal(b.names()[0], 'proxmox_ve_guest_power:shutdown');
});

test('après un arrêt d\'OlogicOS, un « sur batterie » mémorisé ne déclenche rien', async () => {
  const s = await setup();
  s.world.power = false;
  await s.tick();
  s.restart();
  s.world.down = true;
  for (let i = 0; i < 10; i++) await s.tick(i === 0 ? 3600 : 10);
  assert.deepEqual(s.names(), []);
});

test('courant revenu pendant l\'arrêt : étapes restantes annulées, machines éteintes relancées', async () => {
  const s = await setup();
  s.world.power = false;
  for (let i = 0; i < 7; i++) await s.tick();
  assert.deepEqual(s.names(), ['proxmox_ve_guest_power:shutdown']);
  s.world.power = true;
  for (let i = 0; i < 4; i++) await s.tick();
  assert.deepEqual(s.names(), ['proxmox_ve_guest_power:shutdown', 'proxmox_ve_guest_power:start']);
});

test('reprise après redémarrage pendant l\'attente du courant', async () => {
  const s = await setup();
  s.world.power = false;
  for (let i = 0; i < 14; i++) await s.tick();
  s.restart();
  s.world.power = true;
  await s.tick(3600);
  for (let i = 0; i < 12; i++) await s.tick();
  assert.ok(s.names().includes('network_scanner_wake_host'));
});

test('échec d\'une étape : signalé, les suivantes s\'exécutent', async () => {
  const s = await setup();
  s.world.fail.proxmox_ve_guest_power = 'AUTH';
  s.world.power = false;
  for (let i = 0; i < 14; i++) await s.tick();
  assert.ok(s.names().includes('proxmox_ve_node_power:shutdown'));
  assert.ok(s.world.events.some((e) => e.type === 'ups.step-failed' && e.payload.error === 'AUTH'));
});

test('lancement manuel : refusé sans armement, sans rallumage, annulable', async () => {
  const s = await setup({ armed: false });
  await assert.rejects(s.monitor().runNow(s.instance, { simulate: false }), { code: 'not_armed' });
  await s.monitor().runNow(s.instance, { simulate: true });
  await s.monitor().cancel('i1');
  assert.equal((await s.status()).run.phase, 'aborted');
});

test('plan : validation, désarmement et contrôle', async () => {
  assert.equal(validatePlan({ ...PLAN(), armed: true, armedBy: ADMIN }).armed, false);
  assert.throws(() => validatePlan({ ...PLAN(), steps: [{ timeoutSec: 60, targets: [{ kind: 'ssh' }] }] }));
  assert.throws(() => validatePlan({ ...PLAN(), triggers: { lowBattery: false } }));
  const problems = await checkPlan({ mcp: { precheck: async (n) => ({ ok: n !== 'proxmox_ve_node_power', message: 'x' }) } }, validatePlan(PLAN()), {});
  assert.deepEqual(problems.map((p) => p.label), ['pve']);
});

test('lecture NUT et SNMP', () => {
  assert.deepEqual(fromNut({ 'ups.status': 'OB DISCHRG LB', 'battery.charge': '12', 'battery.runtime': '90' }), { onBattery: true, lowBattery: true, replaceBattery: false, charge: 12, runtimeSec: 90, load: null, model: null });
  const r = fromSnmp({ outputSource: 5, batteryStatus: 2, minutes: 10, charge: 80 }, [15, 30], ['1.3.6.1.2.1.33.1.6.3.1']);
  assert.deepEqual([r.onBattery, r.replaceBattery, r.runtimeSec, r.load], [true, true, 600, 30]);
  assert.throws(() => fromSnmp({}), { code: 'SNMP_ERROR' });
});
