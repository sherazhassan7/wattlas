'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { writeContext } from '@/lib/chat/context';
import type { HouseholdContext } from '@/lib/chat/context';

import PhotoCapture from './PhotoCapture';

/**
 * The standalone photo route.
 *
 * Kept as its own entry point for anyone who arrives here directly, but it is
 * now a thin wrapper: the capture, the confirmation screen and the privacy
 * notice all live in `PhotoCapture`, shared with the chat composer. Once the
 * household has confirmed the figures, this page's only job is to offer the two
 * places they can go with them.
 */
export default function PhotoUpload() {
  const router = useRouter();
  const [saved, setSaved] = useState<HouseholdContext | null>(null);

  if (saved) {
    return (
      <div className="wb-photo">
        <section className="wb-card">
          <h2 className="wb-label">Got it</h2>
          <p>
            {saved.household.monthlyUnits} units in {saved.household.city}. Your figures are held in
            this browser tab until you close it.
          </p>
          <div className="wb-handoff">
            <button
              type="button"
              className="wb-submit"
              onClick={() => router.push('/bill/chat')}
            >
              Ask a question about this
            </button>
            <p className="wb-hint">
              Or <Link href="/bill">open the form</Link> to see the full breakdown, add your
              appliances, and check whether solar is worth it.
            </p>
          </div>
        </section>
      </div>
    );
  }

  return (
    <PhotoCapture
      onConfirm={(ctx) => {
        writeContext(ctx);
        setSaved(ctx);
      }}
    />
  );
}
