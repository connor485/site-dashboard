// The sites on the dashboard. Add one here and it appears after the next deploy. Nothing in this file is secret.
export type Site = {
  id: string; name: string; url: string;
  ga4?: { measurementId: string; propertyId?: string }; // propertyId is looked up from the measurement ID when left out
  clarity?: string;                                      // Clarity project ID, linked from the site's detail view
  color: string;
  ownCities?: string[]; // visits from here are not counted as real. Left out: OWN_CITIES in src/ga4.ts
  steps?: string[];     // event names between a visit and a lead, in order, shown in the site's detail view
};

// Colors: checked with the dataviz validator for color-blind separation, all pairs, on white.
export const SITES: Site[] = [
  { id: 'solarapro', name: 'Solara Pro', url: 'https://solarapro.com',
    ga4: { measurementId: 'G-Q4RDPGCEQK', propertyId: '541648079' }, clarity: 'x6z335y2gc',
    color: '#c27a12' },
  { id: 'pearlstreet', name: 'Pearl Street Web', url: 'https://pearlstreetwebcompany.com',
    ga4: { measurementId: 'G-67B9V6Z9G2' },
    color: '#2463b4' },
  { id: 'connorhaney', name: 'connorhaney.com', url: 'https://connorhaney.com',
    ga4: { measurementId: 'G-W10NHRFTLS', propertyId: '571638848' },
    color: '#1f8a70' },
  // The website and its estimate tool share one GA4 property. Broomfield counts here: homes there are possible customers.
  // measurementId is blank until the property exists. The dashboard then says so and shows no numbers for it.
  { id: 'fortynorth', name: 'Forty North', url: 'https://fortynorthenergy.com',
    ga4: { measurementId: '' }, ownCities: [], steps: ['estimate_started', 'estimate_viewed'],
    color: '#8c2f6b' },
];

// What the GA4 event names mean. A lead reached you; intent is someone who started but may not have finished;
// a step is progress on the site itself, before any contact, and is never added to the other counts.
export const EVENTS: Record<string, { kind: 'lead' | 'intent' | 'sale' | 'step'; label: string }> = {
  generate_lead:     { kind: 'lead', label: 'Form sent' },
  form_submitted:    { kind: 'lead', label: 'Form sent' },
  booking_completed: { kind: 'lead', label: 'Call booked' },
  booking_opened:    { kind: 'intent', label: 'Started booking a call' },
  contact_started:   { kind: 'intent', label: 'Started an email to you' },
  begin_checkout:    { kind: 'intent', label: 'Started checkout' },
  purchase:          { kind: 'sale', label: 'Paid' },
  estimate_started:  { kind: 'step', label: 'Entered an address' },
  estimate_viewed:   { kind: 'step', label: 'Saw a price' },
  estimate_by_hand:  { kind: 'step', label: 'Roof needs a quote by hand' },
};
export const PERIODS = [7, 30, 90] as const;

// Social accounts, each shown under one of the sites above. meta: read from Facebook's API with the keys in META_PAGES.
// upload: filled by LinkedIn export files dropped on the Social tab, until LinkedIn grants direct access.
export type Social = { id: string; site: string; network: 'Facebook' | 'Instagram' | 'LinkedIn'; label: string; how: 'meta' | 'upload'; url: string; sends: RegExp };
// One line per Facebook page. Each business has its own key, so one company's key never reads the other's page.
export const META_PAGES: { key: 'META_TOKEN' | 'META_TOKEN_FORTYNORTH'; name: string; match: RegExp; facebook: string; instagram: string }[] = [
  { key: 'META_TOKEN', name: 'Pearl Street', match: /pearl\s*street/i, facebook: 'ps-facebook', instagram: 'ps-instagram' },
  { key: 'META_TOKEN_FORTYNORTH', name: 'Forty North', match: /forty\s*north/i, facebook: 'fn-facebook', instagram: 'fn-instagram' },
];
export const SOCIAL: Social[] = [
  { id: 'ps-facebook', site: 'pearlstreet', network: 'Facebook', label: 'Facebook page', how: 'meta', url: 'https://www.facebook.com/profile.php?id=61597527607511', sends: /facebook|^fb\b/i },
  { id: 'ps-instagram', site: 'pearlstreet', network: 'Instagram', label: 'Instagram', how: 'meta', url: 'https://www.instagram.com/pearlstreetwebco/', sends: /instagram|^ig\b/i },
  { id: 'fn-facebook', site: 'fortynorth', network: 'Facebook', label: 'Facebook page', how: 'meta', url: 'https://www.facebook.com/fortynorthenergy', sends: /facebook|^fb\b/i },
  { id: 'fn-instagram', site: 'fortynorth', network: 'Instagram', label: 'Instagram', how: 'meta', url: 'https://www.instagram.com/fortynorthenergy/', sends: /instagram|^ig\b/i },
  { id: 'sp-linkedin', site: 'solarapro', network: 'LinkedIn', label: 'LinkedIn page', how: 'upload', url: 'https://www.linkedin.com/company/solara-pro/', sends: /linkedin|lnkd/i },
  { id: 'ch-linkedin', site: 'connorhaney', network: 'LinkedIn', label: 'LinkedIn profile', how: 'upload', url: 'https://www.linkedin.com/in/connor-haney-9142895b', sends: /linkedin|lnkd/i },
];
