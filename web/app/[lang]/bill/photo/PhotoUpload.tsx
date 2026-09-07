'use client';

import { useState } from 'react';
import Link from '@/components/i18n/link';
import { useRouter } from 'next/navigation';

import { writeContext } from '@/lib/chat/context';
import type { HouseholdContext } from '@/lib/chat/context';

import PhotoCapture from './PhotoCapture';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

/**
 * The standalone photo route.
 *
 * Kept as its own entry point for anyone who arrives here directly, but it is
 * now a thin wrapper: the capture, the confirmation screen and the privacy
 * notice all live in `PhotoCapture`, shared with the chat composer. Once the
 * household has confirmed the figures, this page's only job is to offer the two
 * places they can go with them.
 */
export default function PhotoUpload({ t }: { t: Bill['upload'] }) {
  const router = useRouter();
  const [saved, setSaved] = useState<HouseholdContext | null>(null);

  if (saved) {
    return (
      <div className="wb-photo">
        <section className="wb-card">
          <h2 className="wb-label">{t.gotItHead}</h2>
          <p>
            {t.gotItBody
              .replace('{units}', String(saved.household.monthlyUnits))
              .replace('{city}', saved.household.city)}
          </p>
          <div className="wb-handoff">
            <button
              type="button"
              className="wb-submit"
              onClick={() => router.push('/bill/chat')}
            >
              {t.gotItAsk}
            </button>
            <p className="wb-hint">
              {t.gotItOr.split('{form}')[0]}
              <Link href="/bill">{t.gotItOrForm}</Link>
              {t.gotItOr.split('{form}')[1]}
            </p>
          </div>
        </section>
      </div>
    );
  }

  return (
    <PhotoCapture
      t={t}
      onConfirm={(ctx) => {
        writeContext(ctx);
        setSaved(ctx);
      }}
    />
  );
}
