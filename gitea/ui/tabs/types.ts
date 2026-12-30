import type { Repo } from '../useGitea';

export interface TabProps {
  instanceId: string;
  repos: Repo[];
  canAct: boolean;
  onChanged: () => void;
}
