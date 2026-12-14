import { Suspense } from 'react';
import { PageLoader } from '@/client/components/loaders';
import { CopilotHub } from '@/client/v2/copilot/CopilotHub';

export default function Page() {
  return (
    <Suspense fallback={<PageLoader />}>
      <CopilotHub />
    </Suspense>
  );
}
