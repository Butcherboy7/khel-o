import type { Metadata } from 'next';
import { VideoForm } from './VideoForm';

export const metadata: Metadata = {
  title: 'Send your video',
  robots: { index: false, follow: false },
};

export default async function VideoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <VideoForm token={token} />
    </div>
  );
}
