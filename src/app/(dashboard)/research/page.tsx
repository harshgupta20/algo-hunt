// The Research tab: the NIFTY research dashboard (research/, shown whole) and My scans (your own stock scans).
import { Suspense } from 'react';
import { PageLoader } from '@/client/components/loaders';
import { ResearchHub } from '@/client/research/ResearchHub';

export default function Page() {
  return (
    <Suspense fallback={<PageLoader />}>
      <ResearchHub />
    </Suspense>
  );
}
