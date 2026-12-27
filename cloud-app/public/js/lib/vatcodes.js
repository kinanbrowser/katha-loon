// VAT categories & ZATCA exemption reason codes (copy of core/inventory.js; test/i18n checks keep them in sync).
export const EXEMPT_CODES = {
  'VATEX-SA-29': ['الخدمات المالية', 'Financial services mentioned in Article 29 of the VAT Regulations'],
  'VATEX-SA-29-7': ['عقد تأمين على الحياة', 'Life insurance services mentioned in Article 29 of the VAT Regulations'],
  'VATEX-SA-30': ['التوريدات العقارية المعفاة', 'Real estate transactions mentioned in Article 30 of the VAT Regulations'],
  'VATEX-SA-32': ['صادرات السلع من المملكة', 'Export of goods'],
  'VATEX-SA-33': ['صادرات الخدمات من المملكة', 'Export of services'],
  'VATEX-SA-34-1': ['النقل الدولي للسلع', 'The international transport of Goods'],
  'VATEX-SA-34-2': ['النقل الدولي للركاب', 'International transport of passengers'],
  'VATEX-SA-34-3': ['الخدمات المرتبطة بالنقل الدولي للركاب', 'Services directly connected and incidental to a Supply of international passenger transport'],
  'VATEX-SA-34-4': ['توريد وسائل النقل المؤهلة', 'Supply of a qualifying means of transport'],
  'VATEX-SA-34-5': ['الخدمات المتعلقة بالسلع أو الركاب المنقولين', 'Any services relating to Goods or passenger transportation, as defined in article twenty five of these Regulations'],
  'VATEX-SA-35': ['الأدوية والمعدات الطبية', 'Medicines and medical equipment'],
  'VATEX-SA-36': ['المعادن المؤهلة', 'Qualifying metals'],
  'VATEX-SA-EDU': ['الخدمات التعليمية الخاصة للمواطن', 'Private education to citizen'],
  'VATEX-SA-HEA': ['الخدمات الصحية الخاصة للمواطن', 'Private healthcare to citizen'],
  'VATEX-SA-MLTRY': ['توريد السلع العسكرية المؤهلة', 'Supply of qualified military goods'],
  'VATEX-SA-OOS': ['خارج نطاق الضريبة', 'Out of scope of VAT'],
};
export const CAT_CODES = { Z: ['VATEX-SA-32', 'VATEX-SA-33', 'VATEX-SA-34-1', 'VATEX-SA-34-2', 'VATEX-SA-34-3', 'VATEX-SA-34-4', 'VATEX-SA-34-5', 'VATEX-SA-35', 'VATEX-SA-36', 'VATEX-SA-EDU', 'VATEX-SA-HEA', 'VATEX-SA-MLTRY'], E: ['VATEX-SA-29', 'VATEX-SA-29-7', 'VATEX-SA-30'], O: ['VATEX-SA-OOS'] };
export const VAT_CATS = ['S', 'Z', 'E', 'O'];
