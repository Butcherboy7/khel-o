import { redirect } from 'next/navigation';

/** "Internships" in the footer: the internships are the open roles on the Careers page. */
export default function InternshipsPage() {
  redirect('/careers#internships');
}
