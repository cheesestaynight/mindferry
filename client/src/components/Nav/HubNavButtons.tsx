import { Brain, Network } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Button, TooltipAnchor } from '@librechat/client';
import type { LibraryButtonProps } from '~/components/Nav/LibraryButton';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const ENTRIES = [
  {
    id: 'second-brain',
    to: '/second-brain',
    labelKey: 'com_nav_second_brain',
    testId: 'nav-second-brain-button',
    Icon: Brain,
    isActive: (pathname: string, search: string) =>
      pathname.startsWith('/second-brain') && !search.includes('tab=agents'),
  },
  {
    id: 'agent-network',
    to: '/second-brain?tab=agents',
    labelKey: 'com_nav_agent_network',
    testId: 'nav-agent-network-button',
    Icon: Network,
    isActive: (pathname: string, search: string) =>
      pathname.startsWith('/second-brain') && search.includes('tab=agents'),
  },
] as const;

/** Clear sidebar entries for Second Brain and Agent Network (hub tabs). */
export default function HubNavButtons({ side = 'right', onNavigate, layout = 'icon' }: LibraryButtonProps) {
  const localize = useLocalize();
  const { pathname, search } = useLocation();
  const isRow = layout === 'row';
  return (
    <>
      {ENTRIES.map(({ id, to, labelKey, testId, Icon, isActive }) => {
        const label = localize(labelKey);
        const active = isActive(pathname, search);
        const button = (
          <Button
            key={id}
            asChild
            variant="ghost"
            size={isRow ? 'row' : 'icon'}
            aria-pressed={active}
            className={cn(
              'shrink-0',
              active ? 'bg-surface-active-alt text-text-primary' : 'text-text-secondary',
              isRow ? 'w-full justify-start' : 'h-9 w-9',
            )}
          >
            <Link
              to={to}
              data-testid={testId}
              aria-label={isRow ? undefined : label}
              onClick={(event) => {
                if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
                onNavigate?.();
              }}
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              {isRow && (
                <span className="text-text-primary min-w-0 truncate text-sm font-medium">{label}</span>
              )}
            </Link>
          </Button>
        );
        return isRow ? button : (
          <TooltipAnchor key={id} side={side} description={label} render={button} />
        );
      })}
    </>
  );
}
