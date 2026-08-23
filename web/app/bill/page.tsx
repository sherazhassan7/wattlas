import type { Metadata } from 'next';
import BillForm from './BillForm';
import BillShell from './BillShell';
import RouteNav from './RouteNav';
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
        <RouteNav />
      </header>

      <BillForm />
      </BillShell>
    </main>
  );
}
