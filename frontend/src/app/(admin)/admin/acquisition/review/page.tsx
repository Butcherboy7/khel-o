import { redirect } from 'next/navigation';

/** Old page: applications and cafés to check now live together on Cafés joining. */
export default function Page() {
  redirect('/admin/joining');
}
