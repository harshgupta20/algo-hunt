import { Suspense } from 'react';
import { PageLoader } from '@/client/components/loaders';
import { JournalHub } from '@/client/journal/JournalHub';

export default function Page() {
  return (
    <Suspense fallback={<PageLoader />}>
      <JournalHub />
    </Suspense>
  );
}
