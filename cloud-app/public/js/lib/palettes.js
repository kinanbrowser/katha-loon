// Selectable color themes. Values copied as-is from
// Kiranism/next-shadcn-dashboard-starter (MIT); see css/palettes.css for the
// token mapping and THIRD_PARTY_NOTICES.md for attribution. `name: null` means
// the label comes from i18n (the brand palette). Preview colors draw the
// picker cards in each palette's own colors.
export const PALETTES = [
 {
  "value": "katha-loon",
  "name": null,
  "preview": {
   "light": {
    "bg": "#F5F5F4",
    "card": "#FFFFFF",
    "sidebar": "#FFFFFF",
    "primary": "#11100D",
    "fg": "#11100D",
    "muted": "#696964",
    "border": "#E2E2DF",
    "chart": [
     "#52AFE6",
     "#EB038D",
     "#F5F012",
     "#11100D"
    ]
   },
   "dark": {
    "bg": "#0B0B0A",
    "card": "#141413",
    "sidebar": "#141413",
    "primary": "#F2F2F0",
    "fg": "#F2F2F0",
    "muted": "#94948E",
    "border": "#2B2B28",
    "chart": [
     "#52AFE6",
     "#FF3FA8",
     "#F5F012",
     "#F2F2F0"
    ]
   }
  }
 },
 {
  "value": "whatsapp",
  "name_ar": "زمردي",
   "name_en": "Emerald",
  "preview": {
   "light": {
    "bg": "oklch(0.9605 0.0046 258.3248)",
    "card": "oklch(1 0 0)",
    "sidebar": "oklch(0.935 0.0066 258.3248)",
    "primary": "oklch(0.4335 0.0754 182.2315)",
    "fg": "oklch(0.2153 0.0187 235.1251)",
    "muted": "oklch(0.51 0.0255 233.7233)",
    "border": "oklch(0.92 0.0051 228.8204)",
    "chart": [
     "oklch(0.761 0.2015 149.7403)",
     "oklch(0.4335 0.0754 182.2315)",
     "oklch(0.5762 0.0995 182.3964)",
     "oklch(0.7356 0.137 232.8053)"
    ]
   },
   "dark": {
    "bg": "oklch(0.1854 0.0182 238.2143)",
    "card": "oklch(0.2848 0.023 235.6578)",
    "sidebar": "oklch(0.2153 0.0187 235.1251)",
    "primary": "oklch(0.6509 0.1283 170.4258)",
    "fg": "oklch(0.9436 0.0051 228.8204)",
    "muted": "oklch(0.6637 0.0236 235.1968)",
    "border": "oklch(0.3351 0.0253 234.8586)",
    "chart": [
     "oklch(0.761 0.2015 149.7403)",
     "oklch(0.6509 0.1283 170.4258)",
     "oklch(0.5762 0.0995 182.3964)",
     "oklch(0.7356 0.137 232.8053)"
    ]
   }
  }
 },
 {
  "value": "claude",
  "name_ar": "طيني",
   "name_en": "Clay",
  "preview": {
   "light": {
    "bg": "oklch(0.9818 0.0054 95.0986)",
    "card": "oklch(0.9818 0.0054 95.0986)",
    "sidebar": "oklch(0.955 0.009 98.8792)",
    "primary": "oklch(0.6171 0.1375 39.0427)",
    "fg": "oklch(0.3438 0.0269 95.7226)",
    "muted": "oklch(0.51 0.0075 97.4233)",
    "border": "oklch(0.8847 0.0069 97.3627)",
    "chart": [
     "oklch(0.5583 0.1276 42.9956)",
     "oklch(0.6898 0.1581 290.4107)",
     "oklch(0.8816 0.0276 93.128)",
     "oklch(0.8822 0.0403 298.1792)"
    ]
   },
   "dark": {
    "bg": "oklch(0.2679 0.0036 106.6427)",
    "card": "oklch(0.2679 0.0036 106.6427)",
    "sidebar": "oklch(0.2357 0.0024 67.7077)",
    "primary": "oklch(0.6724 0.1308 38.7559)",
    "fg": "oklch(0.8074 0.0142 93.0137)",
    "muted": "oklch(0.69 0.0169 99.0657)",
    "border": "oklch(0.3618 0.0101 106.8928)",
    "chart": [
     "oklch(0.5583 0.1276 42.9956)",
     "oklch(0.6898 0.1581 290.4107)",
     "oklch(0.213 0.0078 95.4245)",
     "oklch(0.3074 0.0516 289.323)"
    ]
   }
  }
 },
 {
  "value": "vercel",
  "name_ar": "أحادي",
   "name_en": "Mono",
  "preview": {
   "light": {
    "bg": "oklch(0.99 0 0)",
    "card": "oklch(1 0 0)",
    "sidebar": "oklch(0.965 0 0)",
    "primary": "oklch(0 0 0)",
    "fg": "oklch(0 0 0)",
    "muted": "oklch(0.44 0 0)",
    "border": "oklch(0.92 0 0)",
    "chart": [
     "oklch(0.81 0.17 75.35)",
     "oklch(0.55 0.22 264.53)",
     "oklch(0.72 0 0)",
     "oklch(0.92 0 0)"
    ]
   },
   "dark": {
    "bg": "oklch(0 0 0)",
    "card": "oklch(0.14 0 0)",
    "sidebar": "oklch(0.145 0 0)",
    "primary": "oklch(1 0 0)",
    "fg": "oklch(1 0 0)",
    "muted": "oklch(0.72 0 0)",
    "border": "oklch(0.26 0 0)",
    "chart": [
     "oklch(0.81 0.17 75.35)",
     "oklch(0.58 0.21 260.84)",
     "oklch(0.56 0 0)",
     "oklch(0.44 0 0)"
    ]
   }
  }
 }
];
export const PALETTE_VALUES = PALETTES.map(p => p.value);
export const isPalette = v => PALETTE_VALUES.includes(v);

/** Display name only; internal palette ids stay stable for stored prefs. */
export const paletteName = (x, lang) => (lang === 'en' ? x.name_en : x.name_ar) || null;
