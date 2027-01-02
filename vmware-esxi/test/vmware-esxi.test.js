// Module vmware-esxi : chargé par le loader réel, face à un faux serveur vSphere (SOAP sur HTTPS,
// certificat auto-signé généré à la volée).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { toXml, readResponse, moref } from '../backend/soap.js';
import * as V from '../backend/validate.js';
import * as VM from '../backend/vm.js';
import * as P from '../backend/provision.js';

const ROOT = 'root-key-0123456789-abcdefghij';
const PASSWORD = 'VMW-very-secret-value';
const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); });

let creds;
function cert() {
  if (creds) return creds;
  const dir = mkdtempSync(join(tmpdir(), 'vmw-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  creds = { key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) };
  rmSync(dir, { recursive: true, force: true });
  return creds;
}

const refs = (type, ...ids) => ({ '@xsi:type': 'ArrayOfManagedObjectReference', ManagedObjectReference: ids.map((id) => moref(type, id)) });
const device = (type, fields) => ({ '@xsi:type': type, ...fields });

function freshWorld() {
  const devices = {
    '@xsi:type': 'ArrayOfVirtualDevice',
    VirtualDevice: [
      device('ParaVirtualSCSIController', { key: 1000, busNumber: 0, sharedBus: 'noSharing' }),
      device('VirtualIDEController', { key: 200, busNumber: 0 }),
      device('VirtualDisk', { key: 2000, deviceInfo: { label: 'Hard disk 1' }, backing: device('VirtualDiskFlatVer2BackingInfo', { fileName: '[ds1] web/web.vmdk', diskMode: 'persistent', thinProvisioned: true }), controllerKey: 1000, unitNumber: 0, capacityInKB: 20 * 1048576 }),
      device('VirtualVmxnet3', { key: 4000, deviceInfo: { label: 'Network adapter 1' }, backing: device('VirtualEthernetCardNetworkBackingInfo', { deviceName: 'VM Network' }), connectable: { startConnected: true, allowGuestControl: true, connected: true }, addressType: 'generated', macAddress: '00:0c:29:aa:bb:cc' }),
      device('VirtualCdrom', { key: 3000, backing: device('VirtualCdromRemotePassthroughBackingInfo', { deviceName: '' }), controllerKey: 200, unitNumber: 0 }),
    ],
  };
  const vm = (name, state, extra = {}) => ({
    type: 'VirtualMachine',
    props: {
      name, 'config.template': 'false', 'runtime.powerState': state, 'runtime.host': moref('HostSystem', 'ha-host'), 'runtime.maxCpuUsage': '4000',
      'summary.config.numCpu': '2', 'summary.config.memorySizeMB': '2048', 'summary.config.vmPathName': `[ds1] ${name}/${name}.vmx`,
      'summary.quickStats.overallCpuUsage': '1000', 'summary.quickStats.guestMemoryUsage': '512', 'guest.toolsRunningStatus': 'guestToolsRunning',
      'config.hardware.device': devices, 'config.firmware': 'bios', 'config.annotation': '',
      snapshot: { rootSnapshotList: { snapshot: moref('VirtualMachineSnapshot', '1-snapshot-3'), name: 'before', createTime: '2026-01-01T00:00:00Z' } },
      ...extra,
    },
  });
  return {
    tasks: [],
    objects: {
      'ha-host': {
        type: 'HostSystem',
        props: {
          name: 'esxi1', parent: moref('ComputeResource', 'ha-compute'), 'summary.hardware.numCpuCores': '4', 'summary.hardware.cpuMhz': '2000',
          'summary.hardware.memorySize': String(16 * 1024 ** 3), 'summary.quickStats.overallCpuUsage': '800', 'summary.quickStats.overallMemoryUsage': '4096',
          'runtime.connectionState': 'connected', 'runtime.inMaintenanceMode': 'false',
          datastore: refs('Datastore', 'ds-1'), network: refs('Network', 'net-1'), vm: refs('VirtualMachine', '1', '2'),
          'configManager.networkSystem': moref('HostNetworkSystem', 'networkSystem'), 'configManager.serviceSystem': moref('HostServiceSystem', 'serviceSystem'),
          'configManager.dateTimeSystem': moref('HostDateTimeSystem', 'dts'), 'configManager.autoStartManager': moref('HostAutoStartManager', 'asm'),
          'config.network': {
            vswitch: { name: 'vSwitch0', mtu: '1500', spec: { numPorts: '128', bridge: device('HostVirtualSwitchBondBridge', { nicDevice: 'vmnic0' }) } },
            portgroup: [{ spec: { name: 'Management Network', vlanId: '0', vswitchName: 'vSwitch0' } }, { spec: { name: 'VM Network', vlanId: '0', vswitchName: 'vSwitch0' } }],
            vnic: { device: 'vmk0', portgroup: 'Management Network' }, pnic: { device: 'vmnic0', mac: 'aa:bb' },
          },
          'config.service': { service: [{ key: 'TSM-SSH', label: 'SSH', running: 'false', policy: 'off' }] },
          'config.dateTimeInfo': { ntpConfig: { server: 'pool.ntp.org' } }, 'config.autoStart': { defaults: { enabled: 'false' } },
        },
      },
      'ha-compute': { type: 'ComputeResource', props: { name: 'esxi1', parent: moref('Folder', 'ha-folder-host'), resourcePool: moref('ResourcePool', 'ha-root-pool') } },
      'ha-folder-host': { type: 'Folder', props: { name: 'host', parent: moref('Datacenter', 'ha-datacenter') } },
      'ha-datacenter': { type: 'Datacenter', props: { name: 'ha-datacenter', parent: moref('Folder', 'ha-folder-root'), vmFolder: moref('Folder', 'ha-folder-vm') } },
      'ha-folder-root': { type: 'Folder', props: { name: 'ha-folder-root' } },
      1: vm('web', 'poweredOn'),
      2: vm('db', 'poweredOff'),
      'ds-1': { type: 'Datastore', props: { name: 'ds1', 'summary.type': 'VMFS', 'summary.capacity': '1000', 'summary.freeSpace': '600', 'summary.accessible': 'true', host: { DatastoreHostMount: { key: moref('HostSystem', 'ha-host') } }, browser: moref('HostDatastoreBrowser', 'browser-1') } },
      'net-1': { type: 'Network', props: { name: 'VM Network' } },
      tm: { type: 'TaskManager', props: { recentTask: '' } },
      lm: { type: 'LicenseManager', props: { licenses: { LicenseManagerLicenseInfo: { name: 'Evaluation Mode' } } } },
    },
  };
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, transformTagName: (n) => n.slice(n.indexOf(':') + 1) });
const arr = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const text = (v) => (typeof v === 'object' ? v['#text'] : v);
const envelope = (body) => `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`;

/** Faux vSphere : enregistre les appels ; `world` est mutable pour simuler les transitions. */
async function fakeVsphere({ world = freshWorld(), apiType = 'HostAgent' } = {}) {
  const calls = [];
  const uploads = [];
  const state = { sessions: 0, logouts: 0, valid: new Set(), faults: {} };
  const objectsOf = (spec) => {
    const paths = arr(spec.propSet.pathSet);
    const objects = arr(spec.objectSet).flatMap((o) => {
      const id = text(o.obj);
      return o.obj['@type'] === 'ContainerView'
        ? Object.entries(world.objects).filter(([, v]) => `view-${v.type}` === id).map(([ref, v]) => [ref, v])
        : [[id, world.objects[id]]];
    });
    return objects.map(([ref, v]) => ({ obj: moref(v.type, ref), propSet: paths.filter((p) => v.props[p] !== undefined).map((name) => ({ name, val: v.props[name] })) }));
  };
  const server = https.createServer(cert(), (req, res) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const cookie = /vmware_soap_session=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
      if (req.url.startsWith('/folder/')) {
        if (!state.valid.has(cookie)) { res.statusCode = 401; return res.end(); }
        if (req.method === 'HEAD') { res.statusCode = uploads.some((u) => u.url === req.url) ? 200 : 404; return res.end(); }
        uploads.push({ url: req.url, body });
        res.statusCode = 201; return res.end();
      }
      const request = parser.parse(body).Envelope.Body;
      const method = Object.keys(request)[0];
      const args = request[method];
      calls.push({ method, args, body });
      const fault = (name, status = 500) => { res.statusCode = status; res.end(envelope(`<soapenv:Fault><faultcode>ServerFaultCode</faultcode><faultstring>secret detail</faultstring><detail><${name}Fault xmlns="urn:vim25" xsi:type="${name}"/></detail></soapenv:Fault>`)); };
      const send = (returnval) => res.end(envelope(toXml(`${method}Response`, { '@xmlns': 'urn:vim25', returnval })));
      if (method === 'RetrieveServiceContent') {
        const m = (type, id) => moref(type, id);
        return send({ rootFolder: m('Folder', 'ha-folder-root'), propertyCollector: m('PropertyCollector', 'pc'), viewManager: m('ViewManager', 'vm'), about: { fullName: 'VMware ESXi 8.0.3', version: '8.0.3', apiType }, sessionManager: m('SessionManager', 'sm'), taskManager: m('TaskManager', 'tm'), licenseManager: m('LicenseManager', 'lm'), fileManager: m('FileManager', 'fm') });
      }
      if (method === 'Login') {
        if (String(args.password) !== PASSWORD) return fault('InvalidLogin');
        const id = `s${++state.sessions}`;
        state.valid.add(id);
        res.setHeader('set-cookie', `vmware_soap_session=${id}; Path=/; HttpOnly`);
        return send({ userName: 'root' });
      }
      if (!state.valid.has(cookie)) return fault('NotAuthenticated');
      if (method === 'Logout') { state.logouts += 1; state.valid.delete(cookie); return res.end(envelope('<LogoutResponse xmlns="urn:vim25"/>')); }
      if (state.faults[method]) return fault(state.faults[method]);
      if (method === 'CreateContainerView') return send(moref('ContainerView', `view-${args.type}`));
      if (method === 'DestroyView') return res.end(envelope('<DestroyViewResponse xmlns="urn:vim25"/>'));
      if (method === 'RetrievePropertiesEx') {
        const wanted = objectsOf(args.specSet);
        if (args.specSet.propSet.type === 'Task') {
          return send({ objects: arr(args.specSet.objectSet).map((o) => ({ obj: o.obj, propSet: { name: 'info', val: world.tasks.find((t) => t.id === text(o.obj))?.info ?? { state: 'success', result: moref('VirtualMachine', '3') } } })) });
        }
        // Pagination forcée : deux objets par page.
        state.page = wanted.slice(2);
        return send({ ...(state.page.length ? { token: 't' } : {}), objects: wanted.slice(0, 2) });
      }
      if (method === 'ContinueRetrievePropertiesEx') { const rest = state.page; state.page = rest.slice(2); return send({ ...(state.page.length ? { token: 't' } : {}), objects: rest.slice(0, 2) }); }
      if (method === 'SearchDatastoreSubFolders_Task') return send(moref('Task', 'task-search'));
      if (method.endsWith('_Task')) return send(moref('Task', `task-${calls.length}`));
      return res.end(envelope(`<${method}Response xmlns="urn:vim25"/>`));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  cleanups.push(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const of = (method) => calls.filter((c) => c.method === method);
  return { port: server.address().port, calls, of, uploads, state, world };
}

async function setup() {
  const repos = memoryRepos();
  const pw = await hashPassword('correct-horse');
  for (const role of ['admin', 'viewer', 'operator']) await repos.users.create({ email: `${role}@x.io`, passwordHash: pw, role });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', MCP_API_KEY: ROOT, SCHEDULER_ENABLED: 'false' });
  const app = await buildServer({ withDb: false, repos, config, crypto: createCrypto({ masterKey: 'e'.repeat(64) }) });
  await app.listen({ host: '127.0.0.1', port: 0 });
  cleanups.push(() => app.close());
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const login = async (email) => ({ authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } })).json().accessToken}` });
  const admin = await login('admin@x.io'); const viewer = await login('viewer@x.io'); const operator = await login('operator@x.io');
  const mk = async (port, extra = {}) => {
    const r = await app.inject({ method: 'POST', url: '/api/instances', headers: admin, payload: { moduleId: 'vmware-esxi', name: 'lab', config: { instanceName: 'lab', host: '127.0.0.1', port, username: 'root', password: PASSWORD, ignoreSslErrors: true, ...extra } } });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const client = async (key = ROOT) => {
    const c = new Client({ name: 't', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
    cleanups.push(() => c.close());
    return c;
  };
  const call = (inst, method, path, headers = admin, payload) => app.inject({ method, url: `/api/modules/vmware-esxi/instances/${inst.id}${path}`, headers, payload });
  return { app, repos, admin, viewer, operator, mk, client, call };
}

// ── Unités ───────────────────────────────────────────────────────────────────────────────────────
test('XML : toute valeur est échappée ; les fautes deviennent des codes sans message serveur', () => {
  assert.equal(toXml('name', '</name><x a="1">&'), '<name>&lt;/name&gt;&lt;x a=&quot;1&quot;&gt;&amp;</name>');
  assert.equal(toXml('o', { '@type': 'A"B', '#text': 'v', skip: undefined, l: [1, 2] }), '<o type="A&quot;B">v<l>1</l><l>2</l></o>');
  assert.throws(() => toXml('a b', 1), { code: 'invalid_input' });
  const fault = envelope('<soapenv:Fault><faultstring>secret detail</faultstring><detail><RestrictedVersionFault xsi:type="RestrictedVersion"/></detail></soapenv:Fault>');
  assert.throws(() => readResponse('X', fault, 500), (e) => e.code === 'RESTRICTED' && !e.message.includes('secret'));
});

test('validation : noms, chemins de datastore et ISO', () => {
  for (const bad of ['../x', 'a/b', "a'b", 'a`b', '$(id)', ' x', '-x', '']) assert.throws(() => V.vmName(bad), { code: 'invalid_input' }, bad);
  assert.equal(V.vmName('web 01'), 'web 01');
  for (const bad of ['[ds] ../a.iso', '[ds] /a.iso', '[ds] a/../b.iso', '[ds] a.img', 'ds/a.iso']) assert.throws(() => V.datastorePath(bad), { code: 'invalid_input' }, bad);
  assert.deepEqual(V.datastorePath('[ds1] iso/debian.iso'), { datastore: 'ds1', path: 'iso/debian.iso' });
});

test('.vmx : remplacement, suppression de blocs et valeurs sans injection de ligne', () => {
  const out = VM.editVmx('numvcpus = "1"\nethernet0.present = "TRUE"\nethernet0.networkName = "A"\nmemSize = "512"\n', { numvcpus: 4, 'ethernet0.*': null, annotation: 'a"\nscsi0.present = "TRUE' });
  assert.ok(out.includes('numvcpus = "4"') && out.includes('memSize = "512"') && !out.includes('ethernet0'));
  assert.ok(!out.split('\n').some((l) => l.startsWith('scsi0')), 'pas de ligne injectée');
  const file = P.vmxFile(P.checkSpec({ name: 'new', host: 'ha-host', datastore: 'ds-1', network: 'VM Network', guestId: 'ubuntu64Guest' }));
  assert.ok(file.includes('guestOS = "ubuntu-64"') && file.includes('scsi0:0.fileName = "new.vmdk"'));
});

/** Environnement factice dont l'API refuse les écritures (licence gratuite). */
function restrictedEnv({ isVCenter = false, ssh = true, power = 'poweredOff' } = {}) {
  const commands = [];
  const props = freshWorld().objects[2].props;
  const client = {
    isVCenter, content: { propertyCollector: 'pc' },
    call: async (method) => {
      if (method === 'RetrievePropertiesEx') return { returnval: { objects: { obj: moref('VirtualMachine', '2'), propSet: Object.entries({ ...props, 'runtime.powerState': power }).map(([name, val]) => ({ name, val })) } } };
      throw Object.assign(new Error('RESTRICTED'), { code: 'RESTRICTED' });
    },
  };
  const ctx = {
    db: undefined, events: { emit() {} },
    connectors: { ssh: { hostKey: async () => ({ sha256: 'SHA256:x' }), exec: async (target, command, { stdin }) => { commands.push({ command, stdin, target }); return { code: 0, stdout: command.startsWith('cat ') && !command.startsWith('cat >') ? 'numvcpus = "2"\n' : '7\n', stderr: '' }; } } },
  };
  const cfg = { host: '10.0.0.1', ...(ssh ? { sshPassword: 'pw' } : {}) };
  return { env: { ctx, instance: { id: `ssh-${Math.random()}` }, client, cfg }, commands };
}

test('licence gratuite : repli SSH sur ESXi autonome, clé d\'hôte épinglée, arguments protégés', async () => {
  const { env, commands } = restrictedEnv();
  assert.deepEqual(await VM.power(env, '2', 'start'), { via: 'ssh' });
  assert.equal(commands.at(-1).command, 'vim-cmd vmsvc/power.on 2');
  assert.equal(commands.at(-1).target.hostKeySha256, 'SHA256:x');
  await VM.createSnapshot(env, '2', { name: "a'; reboot #" });
  assert.match(commands.at(-1).command, /snapshot\.create 2 'a'\\''; reboot #' '' 0 0$/);
  await VM.updateVm(env, '2', { cpus: 4 });
  assert.ok(commands.some((c) => c.stdin?.includes('numvcpus = "4"')));
  assert.equal(commands.at(-1).command, 'vim-cmd vmsvc/reload 2');

  await assert.rejects(VM.power(restrictedEnv({ ssh: false }).env, '2', 'start'), { code: 'SSH_NOT_CONFIGURED' });
  await assert.rejects(VM.power(restrictedEnv({ isVCenter: true }).env, '2', 'start'), { code: 'RESTRICTED' });
  await assert.rejects(VM.updateVm(restrictedEnv({ power: 'poweredOn' }).env, '2', { cpus: 4 }), { code: 'vm_running' });
});

// ── Intégration ──────────────────────────────────────────────────────────────────────────────────
test('manifeste chargé ; clé lecture seule limitée aux outils readOnly, outils admin refusés aux clés', async () => {
  const { app, admin, client, mk } = await setup();
  const m = (await app.inject({ url: '/api/modules', headers: admin })).json().find((x) => x.id === 'vmware-esxi');
  assert.equal(m?.status, 'loaded', m?.error);
  // /mcp ne liste les outils d'un module qu'une fois une instance créée.
  await mk(1);
  const names = (await (await client()).listTools()).tools.map((t) => t.name).filter((n) => n.startsWith('vmware_esxi_'));
  assert.ok(names.includes('vmware_esxi_create_vm'));
  assert.ok(!names.includes('vmware_esxi_delete_vm') && !names.includes('vmware_esxi_host_power'));
  const ro = (await app.inject({ method: 'POST', url: '/api/mcp-keys', headers: admin, payload: { name: 'ro' } })).json().key;
  const roNames = (await (await client(ro)).listTools()).tools.map((t) => t.name).filter((n) => n.startsWith('vmware_esxi_')).sort();
  assert.deepEqual(roNames, ['get_create_options', 'get_host_config', 'get_summary', 'get_vm', 'list_datastores', 'list_isos', 'list_tasks', 'list_vms'].map((n) => `vmware_esxi_${n}`));
});

test('test-connection : succès, mot de passe erroné, secret masqué réutilisé, session refermée', async () => {
  const { app, admin, viewer, mk } = await setup();
  const vs = await fakeVsphere();
  const body = { host: '127.0.0.1', port: vs.port, username: 'root', password: PASSWORD };
  const post = (headers, payload) => app.inject({ method: 'POST', url: '/api/modules/vmware-esxi/test-connection', headers, payload });
  assert.deepEqual((await post(admin, body)).json(), { ok: true, version: 'VMware ESXi 8.0.3', vcenter: false, hosts: 1, vms: 2 });
  assert.equal(vs.state.logouts, 1);
  const bad = await post(admin, { ...body, password: 'nope' });
  assert.deepEqual(bad.json(), { ok: false, error: 'AUTH' });
  assert.equal((await post(viewer, body)).statusCode, 403);
  const inst = await mk(vs.port);
  assert.equal((await post(admin, { ...body, password: '********', instanceId: inst.id })).json().ok, true);
  assert.ok(!(await app.inject({ url: `/api/instances/${inst.id}`, headers: admin })).body.includes(PASSWORD));
  assert.deepEqual((await post(admin, { ...body, ignoreSslErrors: false })).json(), { ok: false, error: 'TLS' });
});

test('collecte : snapshot paginé, session réutilisée puis renouvelée, transitions, lecture seule', async () => {
  const { repos, viewer, mk, call } = await setup();
  const vs = await fakeVsphere();
  const inst = await mk(vs.port);
  assert.equal((await call(inst, 'POST', '/refresh')).json().status, 'ok');
  const { snapshot: s } = (await call(inst, 'GET', '/latest', viewer)).json();
  assert.equal(s.hosts[0].cpuPct, 10); assert.equal(s.hosts[0].memPct, 25); assert.equal(s.datastores[0].pct, 40);
  assert.deepEqual([s.totals.vmsRunning, s.totals.vmsStopped], [1, 1]);
  assert.equal(s.license, 'Evaluation Mode');
  assert.equal((await call(inst, 'POST', '/refresh', viewer)).statusCode, 403);

  vs.world.objects[1].props['runtime.powerState'] = 'poweredOff';
  vs.world.objects['ds-1'].props['summary.freeSpace'] = '20';
  vs.state.valid.clear(); // session expirée côté serveur
  assert.equal((await call(inst, 'POST', '/refresh')).json().status, 'degraded');
  assert.equal(vs.state.sessions, 2);
  const types = repos.events._all.map((e) => e.type);
  assert.ok(types.includes('vmware-esxi.vm-stopped-unexpectedly'));
  assert.ok(types.includes('vmware-esxi.datastore-high-usage'));
  assert.ok(!JSON.stringify(repos.events._all).includes(PASSWORD));
});

test('cible injoignable ou identifiants refusés : résultat « degraded » puis « down », sans secret', async () => {
  const { repos, mk, call } = await setup();
  const vs = await fakeVsphere();
  const inst = await mk(vs.port, { password: 'mauvais-secret' });
  assert.equal((await call(inst, 'POST', '/refresh')).json().status, 'degraded');
  const down = (await call(inst, 'POST', '/refresh')).json();
  assert.equal(down.status, 'down'); assert.equal(down.snapshot.error, 'AUTH');
  assert.ok(!JSON.stringify(repos.events._all).includes('mauvais-secret'));
});

test('VM : matériel, alimentation, création, modification, suppression, rôles', async () => {
  const { operator, viewer, mk, call } = await setup();
  const vs = await fakeVsphere();
  const inst = await mk(vs.port);
  const vm = (await call(inst, 'GET', '/vms/1')).json();
  assert.equal(vm.disks[0].sizeGiB, 20); assert.equal(vm.nics[0].network, 'VM Network'); assert.equal(vm.snapshots[0].name, 'before');

  assert.equal((await call(inst, 'POST', '/vms/1/power/stop', viewer)).statusCode, 403);
  assert.equal((await call(inst, 'POST', '/vms/1/power/stop', operator)).statusCode, 200);
  assert.equal(vs.of('PowerOffVM_Task').length, 1);
  assert.equal((await call(inst, 'POST', '/vms/1/power/explode', operator)).statusCode, 400);

  const spec = { name: 'new<vm', host: 'ha-host', datastore: 'ds-1', network: 'VM Network', cpus: 4, memoryMiB: 4096, diskGiB: 40, iso: '[ds1] iso/debian.iso' };
  assert.equal((await call(inst, 'POST', '/vms', operator, { ...spec, name: 'a/b' })).statusCode, 400);
  const created = await call(inst, 'POST', '/vms', operator, spec);
  assert.equal(created.statusCode, 200, created.body);
  const xml = vs.of('CreateVM_Task')[0].body;
  for (const part of ['<name>new&lt;vm</name>', '<numCPUs>4</numCPUs>', '<memoryMB>4096</memoryMB>', `<capacityInKB>${40 * 1048576}</capacityInKB>`, '<vmPathName>[ds1]</vmPathName>', '<pool type="ResourcePool">ha-root-pool</pool>', '<_this type="Folder">ha-folder-vm</_this>']) assert.ok(xml.includes(part), part);

  assert.equal((await call(inst, 'PUT', '/vms/1/disks/2000', operator, { sizeGiB: 10 })).json().message, 'disk_shrink');
  assert.equal((await call(inst, 'PUT', '/vms/1/disks/2000', operator, { sizeGiB: 30 })).statusCode, 200);
  assert.ok(vs.of('ReconfigVM_Task').at(-1).body.includes(`<capacityInKB>${30 * 1048576}</capacityInKB>`));
  assert.equal((await call(inst, 'PUT', '/vms/1/nics/4000', operator, { connected: false })).statusCode, 200);
  assert.ok(vs.of('ReconfigVM_Task').at(-1).body.includes('<macAddress>00:0c:29:aa:bb:cc</macAddress>'), 'MAC conservée');

  assert.equal((await call(inst, 'DELETE', '/vms/2?confirmName=db', operator)).statusCode, 403);
  assert.equal((await call(inst, 'DELETE', '/vms/2?confirmName=nope')).json().message, 'name_mismatch');
  assert.equal((await call(inst, 'DELETE', '/vms/1?confirmName=web')).json().message, 'vm_running');
  assert.equal(vs.of('Destroy_Task').length, 0);
  assert.equal((await call(inst, 'DELETE', '/vms/2?confirmName=db')).statusCode, 200);
  assert.equal(vs.of('Destroy_Task').length, 1);

  vs.state.faults.PowerOnVM_Task = 'RestrictedVersion';
  const restricted = await call(inst, 'POST', '/vms/2/power/start', operator);
  assert.equal(restricted.json().message, 'SSH_NOT_CONFIGURED');
  assert.ok(!restricted.body.includes('secret detail'));
});

test('hôte : configuration, réseau de gestion protégé, maintenance exigée avant redémarrage, ISO en flux', async () => {
  const { app, operator, admin, mk, call } = await setup();
  const vs = await fakeVsphere();
  const inst = await mk(vs.port);
  const cfg = (await call(inst, 'GET', '/hosts/ha-host/config')).json();
  assert.equal(cfg.vswitches[0].management, true); assert.deepEqual(cfg.ntp, ['pool.ntp.org']);

  assert.equal((await call(inst, 'DELETE', '/hosts/ha-host/vswitches/vSwitch0')).json().message, 'management_network');
  assert.equal((await call(inst, 'DELETE', '/hosts/ha-host/portgroups/Management%20Network')).json().message, 'management_network');
  assert.equal((await call(inst, 'POST', '/hosts/ha-host/portgroups', operator, { name: 'dmz', vswitch: 'vSwitch0' })).statusCode, 403);
  assert.equal((await call(inst, 'POST', '/hosts/ha-host/portgroups', admin, { name: 'dmz', vswitch: 'vSwitch0', vlan: 20 })).statusCode, 200);
  assert.ok(vs.of('AddPortGroup')[0].body.includes('<vlanId>20</vlanId>'));
  assert.equal((await call(inst, 'POST', '/hosts/ha-host/power/reboot', admin, { confirmName: 'esxi1' })).json().message, 'not_in_maintenance');
  assert.equal(vs.of('RebootHost_Task').length, 0);
  assert.equal((await call(inst, 'POST', '/hosts/ha-host/maintenance', operator, { enabled: true })).statusCode, 200);

  const upload = (name, headers = operator) => app.inject({ method: 'POST', url: `/api/modules/vmware-esxi/instances/${inst.id}/datastores/ds-1/iso?name=${encodeURIComponent(name)}`, headers: { ...headers, 'content-type': 'application/octet-stream' }, payload: Buffer.from('ISO-DATA') });
  const up = await upload('debian.iso');
  assert.equal(up.statusCode, 200, up.body);
  assert.equal(up.json().path, '[ds1] iso/debian.iso');
  assert.equal(vs.uploads[0].body, 'ISO-DATA');
  assert.match(vs.uploads[0].url, /^\/folder\/iso\/debian\.iso\?dcPath=ha-datacenter&dsName=ds1$/);
  assert.equal((await upload('debian.iso')).json().message, 'name_taken');
  assert.equal((await upload('../x.iso')).statusCode, 400);
});

test('MCP : résumé, liste filtrée, alimentation auditée, arguments incohérents refusés', async () => {
  const { repos, mk, client } = await setup();
  const vs = await fakeVsphere();
  const inst = await mk(vs.port);
  const c = await client();
  const run = (name, args = {}) => c.callTool({ name: `vmware_esxi_${name}`, arguments: { instanceId: inst.id, ...args } });
  const out = (r) => JSON.parse(r.content[0].text);
  assert.equal(out(await run('get_summary')).totals.vmsRunning, 1);
  assert.deepEqual(out(await run('list_vms', { status: 'stopped' })).vms.map((v) => v.name), ['db']);
  assert.equal(out(await run('vm_power', { vm: '2', action: 'start' })).instanceId, inst.id);
  assert.ok(repos.events._all.some((e) => e.type === 'vmware-esxi.action' && e.payload.action === 'mcp.vm.power'));
  assert.equal((await run('manage_disk', { vm: '1', action: 'grow' })).isError, true);
  await assert.rejects(run('manage_host_network', { host: 'ha-host', action: 'remove-vswitch', name: 'vSwitch0' })); // adminOnly : refusé aux clés API
});
