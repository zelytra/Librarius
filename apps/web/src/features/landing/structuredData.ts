import { SITE_NAME, SITE_ORIGIN, absoluteUrl } from '../../shared/site/site';

/**
 * What search engines read about the application (#741): the site, and the application as a
 * free web app. No organisation: the publisher is a person, named in the legal notice only.
 */
export function landingStructuredData(description: string, features: string[]) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SITE_ORIGIN}/#website`,
        url: absoluteUrl('/'),
        name: SITE_NAME,
        description,
        inLanguage: 'fr-FR',
      },
      {
        '@type': 'WebApplication',
        '@id': `${SITE_ORIGIN}/#app`,
        name: SITE_NAME,
        url: absoluteUrl('/welcome'),
        description,
        image: absoluteUrl('/og-image.png'),
        applicationCategory: 'LifestyleApplication',
        operatingSystem: 'Web, Android, iOS',
        browserRequirements: 'Requires JavaScript.',
        inLanguage: 'fr-FR',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
        featureList: features,
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
      },
    ],
  };
}
