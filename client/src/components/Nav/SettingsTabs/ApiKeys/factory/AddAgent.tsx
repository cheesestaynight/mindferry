import { useState } from 'react';
import { Input, Button } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import { useHubAgentNetworkMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { SCOPES } from './Station';
import { agentId } from './model';
import Failed from './Failed';

const EMPTY = {
  name: '',
  provider: '',
  role: '',
  connectorType: 'manual',
  endpoint: '',
  scope: 'project-updates',
  requiresReview: true,
};

/** The add-agent station slot: registers a new agent, which then gets a numbered station of its own. */
export default function AddAgent() {
  const localize = useLocalize();
  const [draft, setDraft] = useState(EMPTY);
  const add = useHubAgentNetworkMutation((agent: typeof EMPTY) =>
    dataService.addHubAgent({
      id: agentId(agent.name),
      name: agent.name.trim(),
      provider: agent.provider.trim() || undefined,
      role: agent.role.trim() || undefined,
      connectorType: agent.connectorType,
      endpoint: agent.endpoint.trim() || undefined,
      scope: agent.scope,
      requiresReview: agent.requiresReview,
      canRead: ['kem'],
    }),
  );
  const set = (patch: Partial<typeof EMPTY>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <li className="nd-panel nd-add">
      <details className="nd-more">
        <summary className="nd-add-summary">
          <span className="nd-actions">
            <span className="nd-tag nd-tag-pink">
              {localize('com_ui_context_hub_nd_add_station_slot')}
            </span>
            <span className="nd-add-title">
              <span aria-hidden="true">+ </span>
              {localize('com_ui_context_hub_nd_add_agent')}
            </span>
            <span className="nd-tag">{localize('com_ui_context_hub_nd_add_capabilities')}</span>
          </span>
          <span className="nd-meta">{localize('com_ui_context_hub_nd_add_agent_hint')}</span>
        </summary>
        <form
          className="nd-stack"
          onSubmit={(event) => {
            event.preventDefault();
            add.mutate(draft, { onSuccess: () => setDraft(EMPTY) });
          }}
        >
          <div className="flex flex-wrap gap-2">
            <label className="nd-field">
              {localize('com_ui_context_hub_nd_agent_name')}
              <Input value={draft.name} onChange={(event) => set({ name: event.target.value })} />
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_nd_agent_provider')}
              <Input
                value={draft.provider}
                onChange={(event) => set({ provider: event.target.value })}
              />
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_nd_agent_role')}
              <Input value={draft.role} onChange={(event) => set({ role: event.target.value })} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="nd-field">
              {localize('com_ui_context_hub_nd_agent_connector')}
              <select
                className="nd-select"
                value={draft.connectorType}
                onChange={(event) => set({ connectorType: event.target.value })}
              >
                <option value="manual">{localize('com_ui_context_hub_nd_connector_manual')}</option>
                <option value="webhook">
                  {localize('com_ui_context_hub_nd_connector_webhook')}
                </option>
                <option value="mcp">MCP</option>
                <option value="api">API</option>
              </select>
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_nd_agent_endpoint')}
              <Input
                type="url"
                value={draft.endpoint}
                placeholder="https://"
                onChange={(event) => set({ endpoint: event.target.value })}
              />
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_nd_sharing')}
              <select
                className="nd-select"
                value={draft.scope}
                onChange={(event) => set({ scope: event.target.value })}
              >
                {SCOPES.map(({ scope, label }) => (
                  <option key={scope} value={scope}>
                    {localize(label)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="nd-check">
            <input
              type="checkbox"
              checked={draft.requiresReview}
              onChange={(event) => set({ requiresReview: event.target.checked })}
            />
            {localize('com_ui_context_hub_nd_gate_toggle')}
          </label>
          <Failed when={add.isError} />
          <div className="nd-actions">
            <Button
              type="submit"
              size="sm"
              disabled={add.isLoading || agentId(draft.name).length === 0}
            >
              {localize('com_ui_context_hub_nd_add_agent')}
            </Button>
          </div>
        </form>
      </details>
    </li>
  );
}
