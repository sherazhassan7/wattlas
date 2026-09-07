import type { Metadata } from 'next';

import PhotoUpload from './PhotoUpload';
import RouteNav from '../RouteNav';
import '../bill.css';
import { getDictionary } from '@/lib/i18n/dictionaries';
import type { Locale } from '@/lib/i18n/config';

export function generateMetadata({ params }: { params: { lang: Locale } }): Metadata {
  const { photo } = getDictionary(params.lang).bill;
  return { title: photo.metaTitle, description: photo.metaDescription };
}

export default function PhotoPage({ params }: { params: { lang: Locale } }) {
  const d = getDictionary(params.lang).bill;
  return (
    <main className="wb">
      <header className="wb-masthead">
        <h1 className="wb-wordmark">{d.photo.title}</h1>
        <p className="wb-standfirst">{d.photo.standfirst}</p>
        <RouteNav t={d.routes} />
      </header>

      <PhotoUpload t={d.upload} />

      <p className="wb-disclaimer">{d.photo.disclaimer}</p>
    </main>
  );
}
