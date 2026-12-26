'use strict';
// Amount in words — Arabic (tafqit) and English — for Saudi Riyal / Halala.

const ONES_M = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
const ONES_F = ['', 'واحدة', 'اثنتان', 'ثلاث', 'أربع', 'خمس', 'ست', 'سبع', 'ثماني', 'تسع'];
const TENS = ['', 'عشرة', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مائة', 'مئتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

// Words for 1..99. gender 'm' = counted noun masculine (riyal), 'f' = feminine (halala).
// Arabic polarity: 3..10 take the opposite gender of the counted noun.
function below100(n, g) {
  if (n === 0) return '';
  const fem = g === 'f';
  if (n < 10) {
    if (n <= 2) return fem ? ONES_F[n] : ONES_M[n];
    return fem ? ONES_F[n] : ONES_M[n];
  }
  if (n === 10) return fem ? 'عشر' : 'عشرة';
  if (n === 11) return fem ? 'إحدى عشرة' : 'أحد عشر';
  if (n === 12) return fem ? 'اثنتا عشرة' : 'اثنا عشر';
  if (n < 20) return (fem ? ONES_F[n - 10] : ONES_M[n - 10]) + (fem ? ' عشرة' : ' عشر');
  const t = Math.floor(n / 10), u = n % 10;
  if (!u) return TENS[t];
  return (fem ? ONES_F[u] : ONES_M[u]) + ' و' + TENS[t];
}

function below1000(n, g, construct = false) {
  const h = Math.floor(n / 100), r = n % 100;
  const parts = [];
  if (h) parts.push(h === 2 && construct && r === 0 ? 'مئتا' : HUNDREDS[h]);
  if (r) parts.push(below100(r, g));
  return parts.join(' و');
}

// scale forms: [one, two, plural(3-10), accusative(11-99), genitive(100s/0)]
const SCALES = [
  null,
  ['ألف', 'ألفان', 'آلاف', 'ألفاً', 'ألف'],
  ['مليون', 'مليونان', 'ملايين', 'مليوناً', 'مليون'],
  ['مليار', 'ملياران', 'مليارات', 'ملياراً', 'مليار'],
];

function scaleGroup(n, forms, last) {
  // when nothing follows the scale word it is in construct with the counted noun (ألف ريال, not ألفاً ريال)
  if (last) forms = [forms[0], forms[1].replace(/ن$/, ''), forms[2], forms[4], forms[4]]; // ألفا ريال (construct)
  if (n === 1) return forms[0];
  if (n === 2) return forms[1];
  const r = n % 100;
  if (n < 100) {
    if (n <= 10) return below100(n, 'm') + ' ' + forms[2];
    return below100(n, 'm') + ' ' + forms[3];
  }
  // >= 100
  if (r === 0) return below1000(n, 'm', true) + ' ' + forms[4];
  if (r <= 2) return below1000(n - r, 'm', true) + ' ' + forms[4] + ' و' + (r === 1 ? forms[0] : forms[1]);
  if (r <= 10) return below1000(n, 'm') + ' ' + forms[2];
  return below1000(n, 'm') + ' ' + forms[3];
}

function intToArabic(n, g = 'm') {
  if (n === 0) return 'صفر';
  const groups = [];
  let x = n; while (x > 0) { groups.push(x % 1000); x = Math.floor(x / 1000); }
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const v = groups[i]; if (!v) continue;
    if (i === 0) parts.push(below1000(v, g));
    else parts.push(scaleGroup(v, SCALES[i], groups.slice(0, i).every(z => z === 0)));
  }
  return parts.join(' و');
}

function riyalNoun(n) {
  const r = n % 100;
  if (n === 1) return 'ريال سعودي واحد';
  if (n === 2) return 'ريالان سعوديان';
  if (r >= 3 && r <= 10 && n < 100) return 'ريالات سعودية';
  if (r >= 11 && r <= 99) return 'ريالاً سعودياً';
  if (r >= 3 && r <= 10) return 'ريالات سعودية';
  return 'ريال سعودي';
}
function halalaNoun(n) {
  if (n === 1) return 'هللة واحدة';
  if (n === 2) return 'هللتان';
  if (n >= 3 && n <= 10) return 'هللات';
  return 'هللة';
}

/** Arabic words for an amount in halalas, e.g. "فقط اثنا عشر ألفاً وستمائة وخمسون ريالاً سعودياً لا غير". */
function amountToArabic(halalas) {
  if (!Number.isSafeInteger(halalas) || halalas < 0) throw new Error('amountToArabic: invalid amount');
  const r = Math.floor(halalas / 100), h = halalas % 100;
  const parts = [];
  if (r > 0 || h === 0) {
    if (r === 1 || r === 2) parts.push(riyalNoun(r));
    else parts.push(intToArabic(r, 'm') + ' ' + riyalNoun(r));
  }
  if (h > 0) {
    if (h === 1 || h === 2) parts.push(halalaNoun(h));
    else parts.push(below100(h, 'f') + ' ' + halalaNoun(h));
  }
  return 'فقط ' + parts.join(' و') + ' لا غير';
}

const E_ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const E_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const E_SCALES = ['', 'Thousand', 'Million', 'Billion'];
function e1000(n) {
  const h = Math.floor(n / 100), r = n % 100; const p = [];
  if (h) p.push(E_ONES[h] + ' Hundred');
  if (r) p.push(r < 20 ? E_ONES[r] : E_TENS[Math.floor(r / 10)] + (r % 10 ? '-' + E_ONES[r % 10] : ''));
  return p.join(' ');
}
function intToEnglish(n) {
  if (n === 0) return 'Zero';
  const p = []; let i = 0;
  while (n > 0) { const g = n % 1000; if (g) p.unshift(e1000(g) + (E_SCALES[i] ? ' ' + E_SCALES[i] : '')); n = Math.floor(n / 1000); i++; }
  return p.join(' ');
}
function amountToEnglish(halalas) {
  if (!Number.isSafeInteger(halalas) || halalas < 0) throw new Error('amountToEnglish: invalid amount');
  const r = Math.floor(halalas / 100), h = halalas % 100;
  const p = [];
  if (r > 0 || h === 0) p.push(intToEnglish(r) + (r === 1 ? ' Saudi Riyal' : ' Saudi Riyals'));
  if (h > 0) p.push(intToEnglish(h) + (h === 1 ? ' Halala' : ' Halalas'));
  return p.join(' and ') + ' Only';
}

module.exports = { amountToArabic, amountToEnglish, intToArabic, intToEnglish };
