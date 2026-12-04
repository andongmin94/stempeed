// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import { AuthClient } from './auth-client.js';
import { mountAuth } from './auth-view.js';
import { mountBoard } from './board-view.js';
import { AssignmentsClient } from './assignments-client.js';
import { mountAssignments } from './assignments-view.js';
import { mountWorkTabs } from './work-tabs.js';
import { mountTheme } from './theme.js';

const scope = new Scope();
const root = document.querySelector('main');
if (!root) throw new Error('Missing application root');
mountTheme(root, scope);
const authRoot = root.querySelector<HTMLElement>('#authentication');
const hostStatus = root.dataset['hostSession'] === 'true' ? root.querySelector<HTMLElement>('#host-session-status') : null;
const auth = authRoot || hostStatus ? new AuthClient(undefined, undefined, () => app.lock()) : undefined;
let authPanel: ReturnType<typeof mountAuth> | undefined;
let generation = 0;
const app = auth && root.dataset['articleEditor'] === 'enabled'
  ? mountWorkTabs(root, (name, panel) => name === 'board'
    ? mountBoard(panel, root, auth, unauthorized)
    : mountAssignments(panel, new AssignmentsClient(() => auth.editorSession), unauthorized), () => Boolean(auth.editorSession))
  : mountBoard(root, root);
scope.add(app.dispose);

function invalidate(): void {
  generation++;
  auth?.invalidate();
  app.render();
}
function unauthorized(): void {
  invalidate();
  if (hostStatus) {
    hostStatus.textContent = '세션이 종료되었습니다. 넥사크로에서 다시 로그인하세요.';
    if (window.parent !== window) window.parent.dispatchEvent(new Event('stempeed-session-expired'));
  } else if (authPanel) void authPanel.refresh();
}
if (authRoot && auth) {
  authPanel = mountAuth(authRoot, auth, app.render);
  scope.add(authPanel.dispose);
}
if (hostStatus && auth) {
  scope.add(() => auth.dispose());
  hostStatus.hidden = false;
  const refresh = async (): Promise<void> => {
    invalidate();
    const own = generation;
    hostStatus.textContent = '넥사크로 로그인 상태를 확인하고 있습니다.';
    try {
      await auth.refresh();
      if (scope.disposed || own !== generation) return;
      hostStatus.textContent = auth.state.user
        ? `${auth.state.user.id} 계정으로 편집할 수 있습니다.` : '편집하려면 넥사크로에서 로그인하세요.';
    } catch {
      if (scope.disposed || own !== generation) return;
      hostStatus.textContent = '로그인 상태를 확인할 수 없습니다. 넥사크로에서 상태를 다시 확인하세요.';
    }
    app.render();
  };
  const unavailable = (): void => {
    invalidate();
    hostStatus.textContent = '편집이 중단되었습니다. 넥사크로에서 로그인 상태를 확인하세요.';
  };
  window.parent.addEventListener('stempeed-session-change', refresh);
  window.parent.addEventListener('stempeed-session-unavailable', unavailable);
  scope.add(() => {
    window.parent.removeEventListener('stempeed-session-change', refresh);
    window.parent.removeEventListener('stempeed-session-unavailable', unavailable);
  });
  void refresh();
}
window.addEventListener('pagehide', event => { if (!event.persisted) scope.dispose(); });
