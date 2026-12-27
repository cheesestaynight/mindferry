import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  Button,
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  OGDialogTrigger,
  TooltipAnchor,
} from '@librechat/client';
import { useGetBillingSubscription } from '~/data-provider';
import { PricingRoute } from '~/components/Pricing/PricingView';
import { useAuthContext } from '~/hooks/AuthContext';
import type { LibraryButtonProps } from '~/components/Nav/LibraryButton';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * Upgrade entry in the sidebar. Opens pricing as an overlay dialog so the
 * side menu and the current workspace stay mounted underneath; closing it
 * returns exactly where the user was. Hidden once Pro/Founding or signed out.
 * The /pricing route still exists for deep links and checkout returns.
 */
export default function UpgradeButton({ side = 'right', layout = 'icon' }: LibraryButtonProps) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  const { isAuthenticated } = useAuthContext();
  const { data: subscription } = useGetBillingSubscription({
    enabled: isAuthenticated === true,
  });
  const isRow = layout === 'row';
  const label = localize('com_nav_upgrade');
  if (isAuthenticated !== true || subscription?.isPro === true) {
    return null;
  }

  const button = (
    <Button
      variant="ghost"
      size={isRow ? 'row' : 'icon'}
      data-testid="nav-upgrade-button"
      aria-label={label}
      className={cn(
        'text-text-primary shrink-0',
        isRow ? 'w-full justify-start' : 'h-9 w-9',
      )}
    >
      <Sparkles className="text-text-primary h-5 w-5 shrink-0" aria-hidden="true" />
      {isRow && (
        <span className="text-text-primary min-w-0 truncate text-sm font-medium">{label}</span>
      )}
    </Button>
  );

  return (
    <OGDialog open={open} onOpenChange={setOpen}>
      {isRow ? (
        <OGDialogTrigger asChild>{button}</OGDialogTrigger>
      ) : (
        <TooltipAnchor
          side={side}
          description={label}
          render={<OGDialogTrigger asChild>{button}</OGDialogTrigger>}
        />
      )}
      <OGDialogContent
        className="flex max-h-[90vh] w-11/12 max-w-5xl flex-col overflow-y-auto"
        aria-describedby={undefined}
      >
        <OGDialogHeader>
          <OGDialogTitle>{label}</OGDialogTitle>
        </OGDialogHeader>
        {open && <PricingRoute />}
      </OGDialogContent>
    </OGDialog>
  );
}
