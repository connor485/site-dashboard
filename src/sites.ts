// The sites on the dashboard. Add one here and it appears after the next deploy. Nothing in this file is secret.
export type Site = {
  id: string; name: string; url: string;
  ga4?: { measurementId: string; propertyId?: string }; // propertyId is looked up from the measurement ID when left out
  clarity?: string;                                      // Clarity project ID, linked from the site's detail view
  color: string;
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
