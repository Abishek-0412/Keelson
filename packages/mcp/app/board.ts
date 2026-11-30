import { App } from '@modelcontextprotocol/ext-apps';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { type BoardItem, parseBoard } from './board-data';

/*
 * The review board an MCP host shows inside the chat. Stored text is only
 * ever set with textContent, so a decision cannot inject markup. Accept and
 * reject go through the app-only `review_decision` tool, which the agent
 * cannot see or call.
 */

const app = new App({ name: 'Throughline board', version: '0.1.0' });
const list = document.getElementById('list') as HTMLUListElement;
const status = document.getElementById('status') as HTMLParagraphElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function render(items: BoardItem[]): void {
  list.replaceChildren(...items.map(card));
  status.textContent = items.length ? `${items.length} waiting` : 'Nothing waiting for review.';
}

function card(item: BoardItem): HTMLLIElement {
  const li = document.createElement('li');
  const accept = el('button', 'Accept', 'accept');
  const reject = el('button', 'Reject', 'reject');
  accept.setAttribute('aria-label', `Accept: ${item.title}`);
  reject.setAttribute('aria-label', `Reject: ${item.title}`);
  accept.addEventListener('click', () => void review(item, 'accept', [accept, reject]));
  reject.addEventListener('click', () => void review(item, 'reject', [accept, reject]));
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(accept, reject);
  const meta = [item.source === 'agent' ? 'Proposed by an agent' : 'Proposed by a person', ...item.tags.map((t) => `#${t}`)].join(' · ');
  li.append(el('h2', item.title), el('p', meta, 'meta'), el('p', item.body, 'body'), actions);
  return li;
}

async function review(item: BoardItem, action: 'accept' | 'reject', buttons: HTMLButtonElement[]): Promise<void> {
  for (const b of buttons) b.disabled = true;
  const result = await app
    .callServerTool({ name: 'review_decision', arguments: { id: item.id, action } })
    .catch((): CallToolResult => ({ isError: true, content: [{ type: 'text', text: 'Could not reach the server.' }] }));
  if (result.isError) {
    for (const b of buttons) b.disabled = false;
    const first = result.content[0];
    status.textContent = first?.type === 'text' ? first.text : 'That did not work.';
    return;
  }
  render(parseBoard(result.structuredContent));
  status.textContent = `${action === 'accept' ? 'Accepted' : 'Rejected'}: ${item.title}`;
}

app.ontoolresult = (params) => render(parseBoard(params.structuredContent));
app.connect().catch(() => {
  status.textContent = 'This view needs an MCP host that supports apps.';
});
