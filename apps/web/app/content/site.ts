export const site = {
  name: 'Narua',
  legalName: 'Narua Design',
  tagline: 'Celebrating Vision With Artistic Experience',
  description: 'Narua helps you do something amazing.',
  url: 'https://naruadesign.com',
  contactEmail: 'info@naruadesign.com',
  logo: '/narua-logo.svg',
  icon: '/favicon.svg',
};

/** Builds the <title> and description meta tags for a route. */
export function pageMeta(title: string | undefined, description: string = site.description) {
  return [
    { title: title ? `${title} — ${site.name}` : site.name },
    { name: 'description', content: description },
    { property: 'og:title', content: title ?? site.name },
    { property: 'og:description', content: description },
  ];
}
