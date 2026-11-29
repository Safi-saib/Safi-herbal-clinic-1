export type Language = 'en' | 'ps' | 'fa';
export type SupportedCurrency = 'AFN' | 'USD' | 'PKR' | 'IRT';

// Central brand and clinic profile configuration shared across navigation, setup/login,
// pre-filled Clinic Settings, Overview, printed receipts, and trilingual modules.
export const BRAND = {
  company: 'Safi Natural Care Clinic',
  product: 'Clinic Management System',
  poweredBy: 'SYSTECH · SAFI SYSTEMS',
  tagline: 'Herbal Medicine · Unani Medicine · Naturopathy — Kabul, Afghanistan',
  taglines: {
    en: 'Herbal Medicine · Unani Medicine · Naturopathy — Kabul, Afghanistan',
    ps: 'ګیاهي درملنه · یوناني طب · طبیعي درملنه — کابل، افغانستان',
    fa: 'طب گیاهی · طب یونانی · طب طبیعی — کابل، افغانستان',
  } as Record<Language, string>,
  currency: 'AFN' as SupportedCurrency,
  supportedCurrencies: ['AFN', 'USD', 'PKR', 'IRT'] as const,
  contact: {
    phone: '+93780299299',
    email: 'info@safihealthcare.com',
    website: 'www.safihealthcare.com',
    address: 'Kabul, Afghanistan',
  },
  theme: {
    obsidian: '#090D0C',
    carbon: '#111A17',
    emerald: '#0E4232',
    imperialGold: '#D4AF37',
    ivory: '#F2F5F4',
    sage: '#A3B2AC',
  },
};

export const CLINIC_PROFILE = {
  name: 'Safi Natural Care Clinic',
  location: 'Kabul, Afghanistan',
  field: 'Herbal Medicine | Unani Medicine | Naturopathy',
  scopeLabel: 'Traditional, Complementary, and Integrative Medicine',
  phone: '+93780299299',
  email: 'info@safihealthcare.com',
  website: 'www.safihealthcare.com',
  hours: 'Sat–Thu · 08:00 – 17:00',
  faithMotto: {
    arabic: 'وَإِذَا مَرِضْتُ فَهُوَ يَشْفِينِ',
    pashto: 'او کله چې زه ناروغ شم، نو همغه (الله) ما ته شفا راکوي',
  },
  overview:
    'A community-based healthcare facility in Kabul, Afghanistan providing traditional and natural medical care through Herbal Medicine, Unani Medicine, and Naturopathy—focused on non-invasive, preventive, ethical, and patient-centered clinical care.',
  vision:
    'To contribute to improved community health and well-being through safe, ethical, and evidence-informed traditional medicine, harmonized with international public health principles.',
  mission: [
    'Provide accessible herbal, Unani, and naturopathic care.',
    'Uphold patient safety, informed consent, ethical practice, and structured clinical documentation.',
  ],
  systemsOfMedicine: [
    {
      title: 'Herbal Medicine',
      detail: 'Plant-based preparations guided by traditional knowledge and phytotherapy principles with strict quality identification and avoidance of toxic or restricted substances.',
    },
    {
      title: 'Unani Medicine',
      detail: 'Traditional Unani clinical assessment and temperament-guided supportive therapy.',
    },
    {
      title: 'Naturopathy',
      detail: 'Non-invasive, preventive, lifestyle-centered natural clinical care.',
    },
  ],
  clinicalServices: [
    'Digestive and metabolic conditions',
    'Musculoskeletal and joint discomfort',
    'Chronic stress and lifestyle-related conditions',
    'Hormonal and reproductive health support',
    'Respiratory and urological supportive care',
    'Skin and hair health (non-cosmetic, therapeutic care)',
  ],
  safetyPrinciples: [
    'Patient Safety: Careful case assessment, avoidance of harmful substances, and appropriate referrals.',
    'Ethical Practice: No exaggerated claims, no guaranteed cures, and respect for patient autonomy.',
    'Informed Consent: Clear explanation of traditional medicine scope and limitations.',
    'Documentation: Structured clinical record-keeping and follow-up.',
  ],
  legalStatement:
    "Safi Natural Care Clinic operates in accordance with Afghanistan's Ministry of Health regulations and within the recognized scope of traditional and natural medicine practice. The clinic does not replace conventional medical care but functions as a complementary health service.",
} as const;

export function getTagline(lang: Language = 'en'): string {
  return BRAND.taglines[lang] ?? BRAND.tagline;
}
