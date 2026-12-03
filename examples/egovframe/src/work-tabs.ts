// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import { element, listen as listenTo } from './form-input.js';

type Work = 'board' | 'assignments';
interface Screen {
  readonly dirty: boolean;
  activate?(): void;
  render(): void;
  lock(): void;
  dispose(): void;
}

/** Switching retains live fields and scroll positions. Closing releases the screen and its requests. */
export function mountWorkTabs(root: HTMLElement, mount: (name: Work, panel: HTMLElement) => Screen,
  canOpenAssignments: () => boolean) {
  const scope = new Scope();
  function get<T extends HTMLElement>(selector: string): T {
    return element<T>(root, selector);
  }
  function listen(node: HTMLElement, type: string, listener: EventListener): void {
    listenTo(scope, node, type, listener);
  }
  type Tab = ReturnType<typeof tab>;
  function tab(name: Work) {
    const panel = get(`[data-work-panel="${name}"]`);
    const original = document.createDocumentFragment();
    for (const child of panel.children) original.append(child.cloneNode(true));
    const button = get<HTMLButtonElement>(`[data-work-tab="${name}"]`);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    panel.tabIndex = -1;
    return { name, panel, original, button,
      open: get<HTMLButtonElement>(`[data-open-work="${name}"]`),
      close: get<HTMLButtonElement>(`[data-close-work="${name}"]`),
      screen: undefined as Screen | undefined, lastFocus: undefined as HTMLElement | undefined,
      lastGrid: undefined as HTMLElement | undefined };
  }
  const tabs = [tab('board'), tab('assignments')];
  const empty = get('#work-empty');
  let active: Tab | undefined;
  function display(): void {
    for (const item of tabs) {
      const selected = active === item;
      item.open.disabled = item.name === 'assignments' && !canOpenAssignments();
      item.panel.hidden = !selected;
      item.button.hidden = !item.screen;
      item.button.tabIndex = selected ? 0 : -1;
      item.button.setAttribute('aria-selected', String(selected));
      item.close.hidden = !selected;
    }
    empty.hidden = Boolean(active);
  }
  function select(item: Tab, focus: 'panel' | 'tab' | 'none'): void {
    if (!item.screen) {
      if (item.open.disabled) return;
      if (!item.panel.childElementCount) item.panel.append(item.original.cloneNode(true));
      item.screen = mount(item.name, item.panel);
    }
    active = item;
    display();
    item.screen.activate?.();
    if (focus === 'tab') item.button.focus();
    if (focus === 'panel') {
      const remembered = item.lastFocus;
      if (remembered && item.panel.contains(remembered) && !remembered.matches(':disabled') &&
          !remembered.closest('[hidden]')) remembered.focus();
      else if (item.lastGrid?.isConnected && !item.lastGrid.closest('[hidden]')) {
        const cell = item.lastGrid.querySelector<HTMLElement>('[tabindex="0"]');
        (cell ?? item.lastGrid).focus();
      } else {
        const first = item.panel.querySelector<HTMLElement>('#keyword, #assignments-search');
        (first && !first.closest('[hidden]') ? first : item.panel).focus();
      }
    }
  }
  function close(item: Tab): void {
    if (!item.screen) return;
    if (item.screen.dirty && !window.confirm('저장하지 않은 변경이 있습니다. 이 업무 탭을 닫으시겠습니까?')) {
      select(item, 'panel');
      return;
    }
    item.screen.dispose();
    item.screen = undefined;
    item.lastFocus = item.lastGrid = undefined;
    delete item.panel.dataset['unsaved'];
    delete item.panel.dataset['assignmentsState'];
    item.panel.removeAttribute('aria-busy');
    item.panel.replaceChildren();
    active = undefined;
    const other = tabs.find(candidate => candidate.screen);
    if (other) select(other, 'panel');
    else { display(); (item.open.disabled ? tabs[0]!.open : item.open).focus(); }
  }
  for (const item of tabs) {
    listen(item.panel, 'focusin', event => {
      if (event.target instanceof HTMLElement && event.target !== item.panel) {
        item.lastFocus = event.target;
        item.lastGrid = event.target.closest<HTMLElement>('[role="grid"]') ?? undefined;
      }
    });
    listen(item.open, 'click', () => select(item, 'panel'));
    listen(item.close, 'click', () => close(item));
    listen(item.button, 'click', () => select(item, 'panel'));
    listen(item.button, 'keydown', event => {
      if (!(event instanceof KeyboardEvent) || event.isComposing) return;
      if (event.key === 'Delete') { event.preventDefault(); close(item); return; }
      const open = tabs.filter(candidate => candidate.screen);
      const index = open.indexOf(item);
      let next: Tab | undefined;
      if (event.key === 'Home') next = open[0];
      else if (event.key === 'End') next = open[open.length - 1];
      else if (event.key === 'ArrowLeft') next = open[(index + open.length - 1) % open.length];
      else if (event.key === 'ArrowRight') next = open[(index + 1) % open.length];
      if (next) { event.preventDefault(); select(next, 'tab'); }
    });
  }
  select(tabs[0]!, 'none');
  scope.add(() => { for (const item of tabs) item.screen?.dispose(); });
  return {
    render() {
      display();
      for (const item of tabs) item.screen?.render();
      if (active?.name === 'assignments' && canOpenAssignments()) active.screen?.activate?.();
    },
    lock() { for (const item of tabs) item.screen?.lock(); },
    dispose: () => scope.dispose(),
  };
}
