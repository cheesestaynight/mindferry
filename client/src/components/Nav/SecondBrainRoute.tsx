import { useSearchParams } from 'react-router-dom';
import HubArchiveBrowser from '~/components/Nav/SettingsTabs/ApiKeys/HubArchiveBrowser';

/**
 * Second Brain workspace, laid out as a scrolling full-stage column beside the
 * folded icon rail. ?tab=agents deep-links the Agent Network tab inside it.
 */
export default function SecondBrainRoute() {
  const [searchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'agents' ? 'agents' : 'dashboard';
  return (
    <div
      className="bg-surface-primary h-full w-full overflow-y-auto"
      data-testid="second-brain-view"
    >
      <div className="mx-auto max-w-7xl px-4 py-6">
        <HubArchiveBrowser initialTab={tab} />
      </div>
    </div>
  );
}
