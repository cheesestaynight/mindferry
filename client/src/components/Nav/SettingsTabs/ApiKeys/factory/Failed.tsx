import { useLocalize } from '~/hooks';

/** Says that an action did not go through, next to the control that started it. */
export default function Failed({ when }: { when: boolean }) {
  const localize = useLocalize();
  if (!when) {
    return null;
  }
  return (
    <p className="nd-pink" role="alert">
      {localize('com_ui_context_hub_nd_action_failed')}
    </p>
  );
}
