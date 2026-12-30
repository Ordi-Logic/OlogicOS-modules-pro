import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, InstancePicker, inputClass, useLiveData } from '@ologicos/sdk';
import { base, useErrText, useSend } from '../useGrafana';
import { useDialog } from '../components/shared';

interface Link { kind: 'docker' | 'linux'; targetInstanceId: string; name: string }
interface Status { state: string; detail: string | null; version: string | null }
const TARGET = { docker: 'docker-manager', linux: 'linux-host-monitor' } as const;

function Linked({ instanceId, link }: { instanceId: string; link: Link }) {
  const { t } = useTranslation('mod:grafana');
  const errText = useErrText();
  const url = `${base(instanceId)}/server/status`;
  const status = useLiveData((signal) => apiFetch<Status>(url, { signal }), { key: `${url}:${link.kind}:${link.targetInstanceId}:${link.name}`, everyMs: 15_000 });
  const { send, busy, error } = useSend(instanceId, status.reload);
  const dialog = useDialog(busy);
  const [logs, setLogs] = useState<string | null>(null);
  const actions = link.kind === 'docker' ? ['start', 'stop', 'restart'] : ['restart'];
  const showLogs = async () => { const r = await send<{ text: string }>('GET', '/server/logs?lines=200'); if (r) setLogs(r.text); };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        <span className="hud-label mr-2">{t(`server.kinds.${link.kind}`)}</span><span className="mr-3">{link.name}</span>
        {status.data && <span className={['running', 'active'].includes(status.data.state) ? 'text-hud-ok' : 'text-hud-danger'} data-testid="grafana-server-state">{status.data.state}</span>}
        {status.data?.detail && <span className="ml-2 text-hud-muted">{status.data.detail}</span>}
        {status.data?.version && <span className="ml-2 text-hud-muted">{status.data.version}</span>}
      </p>
      {status.error ? <p role="alert" className="text-sm text-hud-danger">{errText((status.error as Error).message)}</p> : null}
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(error)}</p>}
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => <Button key={a} onClick={() => dialog.open({ title: t(`server.${a}`), warning: t('server.confirm', { action: t(`server.${a}`), name: link.name }), confirmLabel: t(`server.${a}`), onSubmit: async () => !!(await send('POST', '/server/control', { action: a })) })}>{t(`server.${a}`)}</Button>)}
        <Button disabled={busy} onClick={() => void showLogs()}>{t('server.logs')}</Button>
      </div>
      {logs !== null && <pre className="max-h-80 overflow-auto rounded border border-hud-border p-2 text-xs" data-testid="grafana-logs">{logs || t('nothing')}</pre>}
      {dialog.node}
    </div>
  );
}

function LinkForm({ instanceId, current, onSaved }: { instanceId: string; current: Link | null; onSaved: () => unknown }) {
  const { t } = useTranslation('mod:grafana');
  const errText = useErrText();
  const [kind, setKind] = useState<Link['kind']>(current?.kind ?? 'docker');
  const [target, setTarget] = useState<string | undefined>(current?.targetInstanceId);
  const [name, setName] = useState(current?.name ?? '');
  const { send, busy, error } = useSend(instanceId, onSaved);
  const effective = name.trim() || (kind === 'linux' ? 'grafana-server' : '');
  return (
    <div className="flex max-w-md flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('server.kind')}</span>
        <select className={inputClass} value={kind} onChange={(e) => { setKind(e.target.value as Link['kind']); setTarget(undefined); setName(''); }}>
          <option value="docker">{t('server.kinds.docker')}</option><option value="linux">{t('server.kinds.linux')}</option>
        </select>
      </label>
      <InstancePicker key={kind} moduleId={TARGET[kind]} value={target} onChange={setTarget} />
      <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t(kind === 'docker' ? 'server.container' : 'server.service')}</span>
        <input className={inputClass} value={name} placeholder={kind === 'linux' ? 'grafana-server' : 'grafana'} onChange={(e) => setName(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(error)}</p>}
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy || !target || !effective} onClick={() => void send('PUT', '/link', { link: { kind, targetInstanceId: target, name: effective } })}>{t('server.link')}</Button>
        {current && <Button disabled={busy} onClick={() => void send('PUT', '/link', { link: null })}>{t('server.unlink')}</Button>}
      </div>
    </div>
  );
}

export default function Server({ instanceId, canAct }: { instanceId: string; canAct: boolean }) {
  const { t } = useTranslation('mod:grafana');
  const url = `${base(instanceId)}/link`;
  const { data, reload } = useLiveData((signal) => apiFetch<{ link: Link | null }>(url, { signal }), { key: url });
  if (!data) return <p className="text-sm text-hud-muted">{t('loading')}</p>;
  if (!canAct) return <p className="text-sm text-hud-muted">{t('server.readOnly')}</p>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-hud-muted">{t('server.intro')}</p>
      {data.link && <Linked instanceId={instanceId} link={data.link} />}
      <LinkForm key={data.link ? `${data.link.kind}${data.link.targetInstanceId}` : 'none'} instanceId={instanceId} current={data.link} onSaved={reload} />
    </div>
  );
}
