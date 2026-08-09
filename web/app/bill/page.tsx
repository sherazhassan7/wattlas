import type { Metadata } from 'next';
import Link from 'next/link';
import BillForm from './BillForm';
import BillShell from './BillShell';
import './bill.css';

export const metadata: Metadata = {
  title: 'Where your electricity goes | Wattlas',
  description:
    'Work out where your household units are going, what changing something would actually save, ' +
    'and whether solar is worth it under the 2026 net billing rules. Estimates only. Does not check bills.',
};

export default function BillPage() {
  return (
    <main className="wb">
      <BillShell>
      <header className="wb-masthead">
        <h1 className="wb-wordmark">Where your electricity goes</h1>
        <p className="wb-standfirst">
          Put in the units from your bill. This works out where they are going, what the next unit
          actually costs you, and whether solar would pay. It does not check your bill and it will
          not tell you it is wrong.
        </p>
        {/* Both other routes lead back here. The form is the floor: everything
            the chat and the photo reader do, it does too, without waiting on
            anything and without sending anything anywhere. */}
        <p className="wb-hint">
          <Link href="/bill/photo">Read it from a photo</Link> ·{' '}
          <Link href="/bill/chat">Ask a question instead</Link>
        </p>
      </header>

      <BillForm />
      </BillShell>
    </main>
  );
}
