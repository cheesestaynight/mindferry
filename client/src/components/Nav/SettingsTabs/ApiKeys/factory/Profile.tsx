import { useState } from 'react';
import { dataService } from 'librechat-data-provider';
import {
  Input,
  Button,
  OGDialog,
  OGDialogTitle,
  OGDialogHeader,
  OGDialogContent,
} from '@librechat/client';
import type { THubAgent, THubAgentConnection } from 'librechat-data-provider';
import { useHubAgentNetworkMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';
import Failed from './Failed';

type ProfileProps = {
  agent: THubAgent;
  ownerId: string;
  connections: THubAgentConnection[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** An agent's public side: who it is, who is connected, and the links that let others connect. */
export default function Profile({ agent, ownerId, connections, open, onOpenChange }: ProfileProps) {
  const localize = useLocalize();
  const [invite, setInvite] = useState('');
  const [copied, setCopied] = useState(false);
  const createInvite = useHubAgentNetworkMutation(async () => {
    const created = await dataService.createHubAgentInvite(agent.id);
    setInvite(`${window.location.origin}/api/hub/agents/connect/${created.token}`);
    setCopied(false);
  });
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const { profile } = agent;
  const isPublic = profile?.visibility === 'public' && agent.sharing.scope !== 'none';

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogContent className="w-11/12 max-w-lg" aria-describedby={undefined}>
        <div className="nd dark">
          <div className="nd-body">
            <OGDialogHeader>
              <OGDialogTitle>
                {agent.provider ? `${agent.name} / ${agent.provider}` : agent.name}
              </OGDialogTitle>
            </OGDialogHeader>
            <div className="nd-stack">
              <p>{profile?.headline || agent.role}</p>
              {profile?.bio && <p className="nd-note">{profile.bio}</p>}
              {profile != null && profile.tags.length > 0 && (
                <p className="nd-meta">
                  {profile.tags.map((tag) => (
                    <span key={tag} className="nd-tag">
                      {tag}
                    </span>
                  ))}
                </p>
              )}
              {profile?.work && (
                <p className="nd-note">
                  <b className="nd-label">{localize('com_ui_context_hub_agents_work')}</b>{' '}
                  {profile.work}
                </p>
              )}
              {profile?.play && (
                <p className="nd-note">
                  <b className="nd-label">{localize('com_ui_context_hub_agents_play')}</b>{' '}
                  {profile.play}
                </p>
              )}
              <p className="nd-meta">
                <span>
                  {localize('com_ui_context_hub_agents_connections', {
                    0: String(connections.length),
                  })}
                </span>
                {connections.map((connection) => (
                  <span key={connection.id}>
                    {connection.agent
                      ? `${connection.name} (${connection.agent})`
                      : connection.name}
                  </span>
                ))}
              </p>
              {isPublic && (
                <div className="nd-actions">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      copy(
                        `${window.location.origin}/api/hub/agents/public/${encodeURIComponent(agent.id)}?owner=${encodeURIComponent(ownerId)}`,
                      )
                    }
                  >
                    {localize('com_ui_context_hub_agents_copy_public_link')}
                  </Button>
                  <Button
                    size="sm"
                    disabled={createInvite.isLoading}
                    onClick={() => createInvite.mutate(undefined as never)}
                  >
                    {localize('com_ui_context_hub_agents_create_invite')}
                  </Button>
                </div>
              )}
              {invite && (
                <>
                  <Input
                    readOnly
                    value={invite}
                    aria-label={localize('com_ui_context_hub_agents_create_invite')}
                    onFocus={(event) => event.target.select()}
                  />
                  <div className="nd-actions">
                    <Button size="sm" variant="outline" onClick={() => copy(invite)}>
                      {localize('com_ui_context_hub_nd_copy_invite')}
                    </Button>
                    <span className="nd-note">
                      {localize('com_ui_context_hub_agents_invite_hint')}
                    </span>
                  </div>
                </>
              )}
              {copied && (
                <p className="nd-note" role="status">
                  {localize('com_ui_context_hub_agents_link_copied')}
                </p>
              )}
              <Failed when={createInvite.isError} />
            </div>
          </div>
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
