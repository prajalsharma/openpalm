import { EyeOff, Eye, KeyRound } from 'lucide-react';

/** What is public and what is private. Kept accurate to docs/PRIVACY_BOUNDARY. */
export function PrivacyPoints({ compact }: { compact?: boolean }) {
  const items = [
    { Icon: EyeOff, title: 'Your identity stays private.', body: 'Your wallet is not published in any donor list, and OpenPalm keeps no record linking you to a gift.' },
    { Icon: Eye, title: 'The amount is public.', body: 'Each contribution sits in escrow as a coin, and its value is visible on the public ledger.' },
    { Icon: KeyRound, title: 'Your receipt is your refund key.', body: 'It is saved only in this browser. Download a backup so you can claim a refund if the campaign fails.' },
  ];
  return (
    <ul className={compact ? 'space-y-3' : 'space-y-5'}>
      {items.map(({ Icon, title, body }) => (
        <li key={title} className="flex gap-3">
          <Icon className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden />
          <p className={compact ? 'text-sm text-ink-2' : 'text-base text-ink-2'}>
            <span className="font-medium text-ink">{title}</span> {body}
          </p>
        </li>
      ))}
    </ul>
  );
}
