import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import AssistantPage from '../pages/AssistantPage.tsx';
import { mockFetch, renderWithProviders } from './utils.tsx';

beforeEach(() => {
  localStorage.clear();
  document.cookie = 'marla_csrf=csrf-token-1';
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const now = '2026-01-01T00:00:00Z';
const approval = (over: object = {}) => ({
  id: 'a1', status: 'pending', action: 'mcp.call', title: 'Crear un diseño nuevo en Canva', targetAccount: 'Canva', destination: 'https://mcp.canva.com/mcp', consequences: 'Canva generará un diseño nuevo.',
  payload: { tool: 'create-design', arguments: { brief: 'Cartel de cumpleaños' } }, result: null, error: null, expiresAt: null, createdAt: now, decidedAt: null, executedAt: null, connectorId: 'c1', runId: 'r1', version: 1, ...over,
});
const msg = (id: string, role: string, content: string) => ({ id, role, content, toolCalls: null, toolName: null, runId: 'r1', createdAt: now });

describe('approving from the chat', () => {
  it('shows what will be sent and approves with one click, without leaving the conversation', async () => {
    let approved = false;
    const calls = mockFetch({
      '/api/conversations': [{ id: 'v1', title: 'Cartel', projectId: null, createdAt: now, updatedAt: now }],
      '/api/providers': [{ id: 'p1', kind: 'ollama', label: 'x', enabled: true }],
      '/api/conversations/v1': () => ({
        conversation: { id: 'v1', title: 'Cartel', projectId: null, createdAt: now, updatedAt: now },
        messages: [msg('m1', 'user', 'crea un cartel'), ...(approved ? [msg('m2', 'assistant', '✅ Aprobado y ejecutado: https://www.canva.com/design/DAF1/edit')] : [])],
        runs: [],
        approvals: approved ? [] : [approval()],
      }),
      'POST /api/control/approvals/a1/approve': () => {
        approved = true;
        return approval({ status: 'executed' });
      },
    });
    renderWithProviders(
      <Routes>
        <Route path="/assistant/:conversationId" element={<AssistantPage />} />
      </Routes>,
      { route: '/assistant/v1' },
    );
    const card = await screen.findByRole('region', { name: 'Crear un diseño nuevo en Canva' });
    within(card).getByText('Cartel de cumpleaños');
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar y ejecutar' }));
    await screen.findByRole('link', { name: 'https://www.canva.com/design/DAF1/edit' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Crear un diseño nuevo en Canva' })).toBeNull());
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ version: 1 }]);
  });
});
