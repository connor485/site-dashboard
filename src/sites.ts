// The sites on the dashboard. Add one here and it appears after the next deploy. Nothing in this file is secret.
export type Site = {
  id: string; name: string; url: string;
  ga4?: { measurementId: string; propertyId?: string }; // propertyId is looked up from the measurement ID when left out
  clarity?: string;                                      // Clarity project ID, linked from the site's detail view
  color: { light: string; dark: string };
};

// Colors: checked with the dataviz validator for color-blind separation, all pairs, on white and on the night sky.
export const SITES: Site[] = [
  { id: 'solarapro', name: 'Solara Pro', url: 'https://solarapro.com',
    ga4: { measurementId: 'G-Q4RDPGCEQK', propertyId: '541648079' }, clarity: 'x6z335y2gc',
    color: { light: '#e0650f', dark: '#e2761f' } },
  { id: 'pearlstreet', name: 'Pearl Street Web', url: 'https://pearlstreetwebcompany.com',
    ga4: { measurementId: 'G-67B9V6Z9G2' },
    color: { light: '#009c80', dark: '#00a98c' } },
  { id: 'connorhaney', name: 'connorhaney.com', url: 'https://connorhaney.com',
    ga4: { measurementId: 'G-W10NHRFTLS', propertyId: '571638848' },
    color: { light: '#5a50d8', dark: '#8f86f2' } },
];

// What the GA4 event names mean. A lead reached you; intent is someone who started but may not have finished.
export const EVENTS: Record<string, { kind: 'lead' | 'intent' | 'sale'; label: string }> = {
  generate_lead:     { kind: 'lead', label: 'Form sent' },
  form_submitted:    { kind: 'lead', label: 'Form sent' },
  booking_completed: { kind: 'lead', label: 'Call booked' },
  booking_opened:    { kind: 'intent', label: 'Started booking a call' },
  contact_started:   { kind: 'intent', label: 'Started an email to you' },
  begin_checkout:    { kind: 'intent', label: 'Started checkout' },
  purchase:          { kind: 'sale', label: 'Paid' },
};
export const PERIODS = [7, 30, 90] as const;
