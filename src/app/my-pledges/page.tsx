import type { Metadata } from 'next';
import { Container } from '@/components/ui/container';
import { PageHeader } from '@/components/ui/page-header';
import { MyPledges } from '@/components/pledge/my-pledges';
import { BackupKeysPanel } from '@/components/keys/backup-keys';

export const metadata: Metadata = { title: 'My pledges', robots: { index: false } };

export default function MyPledgesPage() {
  return (
    <Container className="pt-10 sm:pt-14">
      <PageHeader
        title="My pledges"
        description="Pledges signed in this browser. They are stored on this device only. Your money stays in your wallet until a campaign settles."
      />
      <div className="mt-10">
        <MyPledges />
      </div>
      <BackupKeysPanel className="mt-12" />
    </Container>
  );
}
