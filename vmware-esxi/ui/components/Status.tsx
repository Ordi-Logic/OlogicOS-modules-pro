import { useTranslation } from 'react-i18next';
import { errText, type TaskState } from '../useVmware';

/** Résultat d'une opération : code d'erreur traduit ou avancement de la tâche vSphere. */
export default function Status({ error, task }: { error: string | null; task: { state: TaskState } | null }) {
  const { t } = useTranslation('mod:vmware-esxi');
  if (error) return <p role="alert" className="text-sm text-hud-danger">{t('actionError', { code: errText(t, error) })}</p>;
  if (!task) return null;
  return <p role="status" className={`text-sm ${task.state === 'ok' ? 'text-hud-ok' : task.state === 'error' ? 'text-hud-danger' : 'text-hud-muted'}`}>{t(`taskState.${task.state}`)}</p>;
}
