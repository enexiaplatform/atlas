import type { ShellContext } from './enexia/platform';
import type { Workspace } from './data';

// The shell is mounted only after /api/me has selected a current membership.
export function atlasShell(workspace: Pick<Workspace, 'name' | 'role'>, pilot: boolean): ShellContext {
  return {
    app: 'atlas',
    identity: pilot ? 'demo' : 'signed-in',
    workspace: workspace.name,
    launch: workspace.role?.trim() ? ['memoire'] : [],
  };
}
