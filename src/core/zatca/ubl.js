'use strict';
// UBL 2.1 invoice XML per the ZATCA XML Implementation Standard (standard 0100000 / simplified 0200000; 388 invoice, 381 credit, 383 debit),
// enveloped XAdES signature, invoice hash, QR TLV (9 tags). Amounts are integer halalas -> "0.00".
const crypto = require('crypto');
const { invoiceHash } = require('./c14n');
const zc = require('./crypto');
const qr = require('./qr');

const NS = 'xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"';
const FIRST_PIH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ=='; // base64(hex(sha256("0")))
const UNIT_CODE = { piece: 'PCE', m2: 'MTK', meter: 'MTR', set: 'SET', sheet: 'ST', hour: 'HUR', box: 'BX', roll: 'RO', pack: 'PK', kg: 'KGM', liter: 'LTR', carton: 'CT' };
const TYPE_CODE = { invoice: '388', credit: '381', debit: '383' };

const x = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const amt = h => { const neg = h < 0; const a = Math.abs(h); return (neg ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0'); };
const qty = m => { const i = Math.floor(m / 1000); const f = m % 1000; return i + '.' + String(f).padStart(3, '0') + '000'; };
const pct = bp => (bp / 100).toFixed(2);
const A = (tag, h) => `<cbc:${tag} currencyID="SAR">${amt(h)}</cbc:${tag}>`;

function address(a, ind) {
  const i = ' '.repeat(ind);
  const rows = [];
  if (a.street) rows.push(`<cbc:StreetName>${x(a.street)}</cbc:StreetName>`);
  if (a.building_no) rows.push(`<cbc:BuildingNumber>${x(a.building_no)}</cbc:BuildingNumber>`);
  if (a.additional_no) rows.push(`<cbc:PlotIdentification>${x(a.additional_no)}</cbc:PlotIdentification>`);
  if (a.district) rows.push(`<cbc:CitySubdivisionName>${x(a.district)}</cbc:CitySubdivisionName>`);
  if (a.city) rows.push(`<cbc:CityName>${x(a.city)}</cbc:CityName>`);
  if (a.postal_code) rows.push(`<cbc:PostalZone>${x(a.postal_code)}</cbc:PostalZone>`);
  rows.push(`<cac:Country>\n${i}    <cbc:IdentificationCode>${x(a.country || 'SA')}</cbc:IdentificationCode>\n${i}</cac:Country>`);
  return `${i}<cac:PostalAddress>\n${rows.map(r => i + '    ' + r).join('\n')}\n${i}</cac:PostalAddress>`;
}
function taxCategory(cat, percentBp, exemptCode, exemptReason, ind) {
  const i = ' '.repeat(ind);
  return `${i}<cac:TaxCategory>
${i}    <cbc:ID schemeID="UN/ECE 5305" schemeAgencyID="6">${cat}</cbc:ID>
${i}    <cbc:Percent>${pct(percentBp)}</cbc:Percent>${exemptCode ? `
${i}    <cbc:TaxExemptionReasonCode>${x(exemptCode)}</cbc:TaxExemptionReasonCode>
${i}    <cbc:TaxExemptionReason>${x(exemptReason)}</cbc:TaxExemptionReason>` : ''}
${i}    <cac:TaxScheme>
${i}        <cbc:ID schemeID="UN/ECE 5153" schemeAgencyID="6">VAT</cbc:ID>
${i}    </cac:TaxScheme>
${i}</cac:TaxCategory>`;
}

/**
 * Build the invoice body. doc = {
 *  number, uuid, issueDate, issueTime, kind ('invoice'|'credit'|'debit'), simplified (bool), icv, pih, billingRef, instructionNote,
 *  seller:{name, vat_no, crn, street, building_no, additional_no, district, city, postal_code, country},
 *  buyer:{name, vat_no, id_type, id_no, street, building_no, additional_no, district, city, postal_code, country},
 *  supplyDate, supplyEndDate, paymentMeans,
 *  lines:[{name, unit, qty(milli), price(h), discount(h), net(h), vat(h), total(h), cat, rate(bp), exemptCode, exemptReason}],
 *  taxable, vat, total }
 * UBLExtensions / Signature / QR placeholders are filled by sign().
 */
function build(doc) {
  const sub = doc.simplified ? '0200000' : '0100000';
  const buyer = doc.buyer || {};
  const groups = new Map();
  for (const l of doc.lines) { const k = `${l.cat}|${l.rate}|${l.exemptCode || ''}`; const g = groups.get(k) || { cat: l.cat, rate: l.rate, exemptCode: l.exemptCode, exemptReason: l.exemptReason, taxable: 0, vat: 0 }; g.taxable += l.net; g.vat += l.vat; groups.set(k, g); }
  const lineExt = doc.lines.reduce((a, l) => a + l.net, 0);
  const vatTotal = [...groups.values()].reduce((a, g) => a + g.vat, 0);
  if (lineExt !== doc.taxable || vatTotal !== doc.vat || doc.total !== doc.taxable + doc.vat) throw new Error('ZATCA_TOTALS_MISMATCH');
  const buyerParty = [];
  if (buyer.id_no && !buyer.vat_no) buyerParty.push(`            <cac:PartyIdentification>\n                <cbc:ID schemeID="${x(buyer.id_type || 'OTH')}">${x(buyer.id_no)}</cbc:ID>\n            </cac:PartyIdentification>`);
  if (buyer.street || buyer.city || !doc.simplified) buyerParty.push(address(buyer, 12));
  if (buyer.vat_no) buyerParty.push(`            <cac:PartyTaxScheme>\n                <cbc:CompanyID>${x(buyer.vat_no)}</cbc:CompanyID>\n                <cac:TaxScheme>\n                    <cbc:ID>VAT</cbc:ID>\n                </cac:TaxScheme>\n            </cac:PartyTaxScheme>`);
  if (buyer.name) buyerParty.push(`            <cac:PartyLegalEntity>\n                <cbc:RegistrationName>${x(buyer.name)}</cbc:RegistrationName>\n            </cac:PartyLegalEntity>`);
  const s = doc.seller;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice ${NS}>__UBL_EXTENSIONS__
    <cbc:ProfileID>reporting:1.0</cbc:ProfileID>
    <cbc:ID>${x(doc.number)}</cbc:ID>
    <cbc:UUID>${doc.uuid}</cbc:UUID>
    <cbc:IssueDate>${doc.issueDate}</cbc:IssueDate>
    <cbc:IssueTime>${doc.issueTime}</cbc:IssueTime>
    <cbc:InvoiceTypeCode name="${sub}">${TYPE_CODE[doc.kind]}</cbc:InvoiceTypeCode>${doc.note ? `
    <cbc:Note languageID="ar">${x(doc.note)}</cbc:Note>` : ''}
    <cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode>
    <cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>${doc.kind !== 'invoice' ? `
    <cac:BillingReference>
        <cac:InvoiceDocumentReference>
            <cbc:ID>${x(doc.billingRef)}</cbc:ID>
        </cac:InvoiceDocumentReference>
    </cac:BillingReference>` : ''}
    <cac:AdditionalDocumentReference>
        <cbc:ID>ICV</cbc:ID>
        <cbc:UUID>${doc.icv}</cbc:UUID>
    </cac:AdditionalDocumentReference>
    <cac:AdditionalDocumentReference>
        <cbc:ID>PIH</cbc:ID>
        <cac:Attachment>
            <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${doc.pih}</cbc:EmbeddedDocumentBinaryObject>
        </cac:Attachment>
    </cac:AdditionalDocumentReference>
    <cac:AdditionalDocumentReference>
        <cbc:ID>QR</cbc:ID>
        <cac:Attachment>
            <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">__QR__</cbc:EmbeddedDocumentBinaryObject>
        </cac:Attachment>
    </cac:AdditionalDocumentReference>
    <cac:Signature>
        <cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID>
        <cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod>
    </cac:Signature>
    <cac:AccountingSupplierParty>
        <cac:Party>
            <cac:PartyIdentification>
                <cbc:ID schemeID="CRN">${x(s.crn)}</cbc:ID>
            </cac:PartyIdentification>
${address(s, 12)}
            <cac:PartyTaxScheme>
                <cbc:CompanyID>${x(s.vat_no)}</cbc:CompanyID>
                <cac:TaxScheme>
                    <cbc:ID>VAT</cbc:ID>
                </cac:TaxScheme>
            </cac:PartyTaxScheme>
            <cac:PartyLegalEntity>
                <cbc:RegistrationName>${x(s.name)}</cbc:RegistrationName>
            </cac:PartyLegalEntity>
        </cac:Party>
    </cac:AccountingSupplierParty>
    <cac:AccountingCustomerParty>
        <cac:Party>
${buyerParty.join('\n')}
        </cac:Party>
    </cac:AccountingCustomerParty>${doc.supplyDate ? `
    <cac:Delivery>
        <cbc:ActualDeliveryDate>${doc.supplyDate}</cbc:ActualDeliveryDate>${doc.supplyEndDate ? `
        <cbc:LatestDeliveryDate>${doc.supplyEndDate}</cbc:LatestDeliveryDate>` : ''}
    </cac:Delivery>` : ''}
    <cac:PaymentMeans>
        <cbc:PaymentMeansCode>${x(doc.paymentMeans || '10')}</cbc:PaymentMeansCode>${doc.kind !== 'invoice' ? `
        <cbc:InstructionNote>${x(doc.instructionNote)}</cbc:InstructionNote>` : ''}
    </cac:PaymentMeans>
    <cac:TaxTotal>
        ${A('TaxAmount', doc.vat)}
    </cac:TaxTotal>
    <cac:TaxTotal>
        ${A('TaxAmount', doc.vat)}
${[...groups.values()].map(g => `        <cac:TaxSubtotal>
            ${A('TaxableAmount', g.taxable)}
            ${A('TaxAmount', g.vat)}
${taxCategory(g.cat, g.rate, g.exemptCode, g.exemptReason, 12)}
        </cac:TaxSubtotal>`).join('\n')}
    </cac:TaxTotal>
    <cac:LegalMonetaryTotal>
        ${A('LineExtensionAmount', lineExt)}
        ${A('TaxExclusiveAmount', doc.taxable)}
        ${A('TaxInclusiveAmount', doc.total)}
        ${A('AllowanceTotalAmount', 0)}
        ${A('PrepaidAmount', 0)}
        ${A('PayableAmount', doc.total)}
    </cac:LegalMonetaryTotal>
${doc.lines.map((l, n) => `    <cac:InvoiceLine>
        <cbc:ID>${n + 1}</cbc:ID>
        <cbc:InvoicedQuantity unitCode="${UNIT_CODE[l.unit] || 'PCE'}">${qty(l.qty)}</cbc:InvoicedQuantity>
        ${A('LineExtensionAmount', l.net)}${l.discount ? `
        <cac:AllowanceCharge>
            <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
            <cbc:AllowanceChargeReason>discount</cbc:AllowanceChargeReason>
            ${A('Amount', l.discount)}
        </cac:AllowanceCharge>` : ''}
        <cac:TaxTotal>
            ${A('TaxAmount', l.vat)}
            ${A('RoundingAmount', l.total)}
        </cac:TaxTotal>
        <cac:Item>
            <cbc:Name>${x(l.name)}</cbc:Name>
            <cac:ClassifiedTaxCategory>
                <cbc:ID>${l.cat}</cbc:ID>
                <cbc:Percent>${pct(l.rate)}</cbc:Percent>
                <cac:TaxScheme>
                    <cbc:ID>VAT</cbc:ID>
                </cac:TaxScheme>
            </cac:ClassifiedTaxCategory>
        </cac:Item>
        <cac:Price>
            ${A('PriceAmount', l.price)}
        </cac:Price>
    </cac:InvoiceLine>`).join('\n')}
</Invoice>
`;
}

const DS = 'xmlns:ds="http://www.w3.org/2000/09/xmldsig#"';
/** SignedProperties as written in the document (indentation matters: ZATCA digests the element text as it appears). */
function signedProps({ time, certHash, issuer, serial }, nsForDigest) {
  const d = nsForDigest ? ' ' + DS : '';
  const i = ' '.repeat(32);
  return `<xades:SignedProperties${nsForDigest ? ' xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"' : ''} Id="xadesSignedProperties">
${i}    <xades:SignedSignatureProperties>
${i}        <xades:SigningTime>${time}</xades:SigningTime>
${i}        <xades:SigningCertificate>
${i}            <xades:Cert>
${i}                <xades:CertDigest>
${i}                    <ds:DigestMethod${d} Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
${i}                    <ds:DigestValue${d}>${certHash}</ds:DigestValue>
${i}                </xades:CertDigest>
${i}                <xades:IssuerSerial>
${i}                    <ds:X509IssuerName${d}>${x(issuer)}</ds:X509IssuerName>
${i}                    <ds:X509SerialNumber${d}>${serial}</ds:X509SerialNumber>
${i}                </xades:IssuerSerial>
${i}            </xades:Cert>
${i}        </xades:SigningCertificate>
${i}    </xades:SignedSignatureProperties>
${i}</xades:SignedProperties>`;
}
function extensions({ hash, spHash, signature, cert, sp }) {
  return `<ext:UBLExtensions>
    <ext:UBLExtension>
        <ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI>
        <ext:ExtensionContent>
            <sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2">
                <sac:SignatureInformation>
                    <cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>
                    <sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID>
                    <ds:Signature ${DS} Id="signature">
                        <ds:SignedInfo>
                            <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>
                            <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>
                            <ds:Reference Id="invoiceSignedData" URI="">
                                <ds:Transforms>
                                    <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                        <ds:XPath>not(//ancestor-or-self::ext:UBLExtensions)</ds:XPath>
                                    </ds:Transform>
                                    <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                        <ds:XPath>not(//ancestor-or-self::cac:Signature)</ds:XPath>
                                    </ds:Transform>
                                    <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                        <ds:XPath>not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])</ds:XPath>
                                    </ds:Transform>
                                    <ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>
                                </ds:Transforms>
                                <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
                                <ds:DigestValue>${hash}</ds:DigestValue>
                            </ds:Reference>
                            <ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties">
                                <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
                                <ds:DigestValue>${spHash}</ds:DigestValue>
                            </ds:Reference>
                        </ds:SignedInfo>
                        <ds:SignatureValue>${signature}</ds:SignatureValue>
                        <ds:KeyInfo>
                            <ds:X509Data>
                                <ds:X509Certificate>${cert}</ds:X509Certificate>
                            </ds:X509Data>
                        </ds:KeyInfo>
                        <ds:Object>
                            <xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="signature">
                                ${sp}
                            </xades:QualifyingProperties>
                        </ds:Object>
                    </ds:Signature>
                </sac:SignatureInformation>
            </sig:UBLDocumentSignatures>
        </ext:ExtensionContent>
    </ext:UBLExtension>
</ext:UBLExtensions>`;
}

/** Sign: hash -> ECDSA -> signed properties digest -> extensions -> QR. Returns {xml, hash, qr, signature}. */
function sign(unsignedXml, { certB64, privateKeyPem, signingTime, doc }) {
  const probe = unsignedXml.replace('__UBL_EXTENSIONS__', '').replace('__QR__', 'QR');
  const hash = invoiceHash(probe);
  const ci = zc.certInfo(certB64);
  const signature = zc.signHash(hash, privateKeyPem);
  const props = { time: signingTime || new Date().toISOString().slice(0, 19), certHash: ci.hash, issuer: ci.issuer, serial: ci.serial };
  const spHash = Buffer.from(crypto.createHash('sha256').update(signedProps(props, true), 'utf8').digest('hex')).toString('base64');
  const qrB64 = qr.encode(qrFields(doc, hash, signature, ci));
  const xml = unsignedXml.replace('__UBL_EXTENSIONS__', extensions({ hash, spHash, signature, cert: ci.body, sp: signedProps(props, false) })).replace('__QR__', qrB64);
  if (invoiceHash(xml) !== hash) throw new Error('ZATCA_HASH_UNSTABLE');
  return { xml, hash, qr: qrB64, signature };
}
function qrFields(doc, hash, signature, ci) {
  const f = [doc.seller.name, doc.seller.vat_no, `${doc.issueDate}T${doc.issueTime}`, amt(doc.total), amt(doc.vat)];
  if (hash) { f.push(hash, signature, ci.publicKeyDer); if (doc.simplified) f.push(ci.signature); }
  return f;
}
/** Phase-1 (generation) QR: 5 tags only. */
const phase1Qr = doc => qr.encode(qrFields(doc));

module.exports = { FIRST_PIH, UNIT_CODE, build, sign, signedProps, phase1Qr, qrFields, amt };
