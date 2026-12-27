import { useSearchParams } from 'react-router-dom';
import HubArchiveBrowser from '~/components/Nav/SettingsTabs/ApiKeys/HubArchiveBrowser';

/** Full-page Second Brain; ?tab=agents deep-links the Agent Network tab. */
export default function SecondBrainRoute() {
  const [searchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'agents' ? 'agents' : 'dashboard';
  return (
    <main className="mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden px-4 py-4">
      <HubArchiveBrowser initialTab={tab} />
    </main>
  );
}
