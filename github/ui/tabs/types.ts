import type { Repo } from '../useGithub';

export interface TabProps {
  instanceId: string;
  repos: Repo[];
  canAct: boolean;
  onChanged: () => void;
}
