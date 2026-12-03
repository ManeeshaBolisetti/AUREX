const PDFDocument = require('pdfkit');
const { formatGrams, formatRupeesIndian } = require('../utils/money');

const money = (paise) => formatRupeesIndian(paise);

function makingText(line) {
  if (line.makingMethod === 'percentage') return `${(line.makingRateValue / 100).toFixed(2)}% of metal`;
  if (line.makingMethod === 'per_gram') return `Rs. ${money(line.makingRateValue)} per g`;
  return 'fixed amount';
}

function dateText(text) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '');
  return match ? `${Number(match[3])} ${months[Number(match[2]) - 1]} ${match[1]}` : String(text || '');
}

const COLUMNS = [
  { key: 'no', title: '#', width: 16, align: 'left' },
  { key: 'description', title: 'Item', width: 112, align: 'left' },
  { key: 'metal', title: 'Metal', width: 52, align: 'left' },
  { key: 'gross', title: 'Gross (g)', width: 38, align: 'right' },
  { key: 'stone', title: 'Stone (g)', width: 34, align: 'right' },
  { key: 'net', title: 'Net (g)', width: 38, align: 'right' },
  { key: 'rate', title: 'Rate / g', width: 48, align: 'right' },
  { key: 'value', title: 'Metal value', width: 58, align: 'right' },
  { key: 'making', title: 'Making', width: 52, align: 'right' },
  { key: 'total', title: 'Total', width: 62, align: 'right' },
];

// Draws an invoice as a PDF from the saved invoice record. The PDF is made on demand and is not
// stored anywhere: asking again for the same invoice gives the same document, because it is
// built only from the permanent invoice rows. Returns a Buffer.
function renderInvoicePdf({ invoice, lines, payments }, { shopName = 'AUREX' } = {}) {
  return new Promise((resolve, reject) => {
    // Not compressed, so the file is simple and its text can be checked in tests.
    const doc = new PDFDocument({ size: 'A4', margin: 36, compress: false, info: { Title: `Invoice ${invoice.number}`, Author: shopName } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const contentWidth = right - left;

    doc.font('Helvetica-Bold').fontSize(20).text(shopName, left, 36);
    doc.font('Helvetica').fontSize(10).fillColor('#555').text('INVOICE', left, 40, { width: contentWidth, align: 'right' });
    doc.fillColor('#000');

    doc.font('Helvetica-Bold').fontSize(12).text(invoice.number, left, 64, { width: contentWidth, align: 'right' });
    doc.font('Helvetica').fontSize(10).text(`Date: ${dateText(invoice.date)}`, left, 80, { width: contentWidth, align: 'right' });
    if (invoice.status === 'cancelled') {
      doc.font('Helvetica-Bold').fontSize(14).fillColor('#a00').text('CANCELLED', left, 96, { width: contentWidth, align: 'right' });
      doc.fillColor('#000');
    }

    doc.font('Helvetica-Bold').fontSize(10).text('Bill to', left, 64);
    doc.font('Helvetica').fontSize(10).text(invoice.customer.name, left, 78);
    let infoY = 92;
    if (invoice.customer.mobile) { doc.text(`Mobile: ${invoice.customer.mobile}`, left, infoY); infoY += 13; }
    if (invoice.customer.address) { doc.text(invoice.customer.address, left, infoY, { width: 260 }); infoY += 13; }
    if (invoice.estimateNumber) { doc.text(`From estimate ${invoice.estimateNumber}`, left, infoY); infoY += 13; }

    let y = Math.max(infoY + 14, 124);
    const drawHeader = () => {
      doc.rect(left, y - 3, contentWidth, 18).fill('#f1ede0');
      doc.fillColor('#000').font('Helvetica-Bold').fontSize(8);
      let x = left;
      for (const column of COLUMNS) {
        doc.text(column.title, x + 2, y + 2, { width: column.width - 4, align: column.align });
        x += column.width;
      }
      y += 20;
    };
    drawHeader();

    doc.font('Helvetica').fontSize(8);
    for (const line of lines) {
      if (y > 730) {
        doc.addPage();
        y = 40;
        drawHeader();
        doc.font('Helvetica').fontSize(8);
      }
      const cells = {
        no: String(line.lineNo),
        description: `${line.code ? `${line.code}  ` : ''}${line.description}`,
        metal: `${line.metal} ${line.purity}`,
        gross: formatGrams(line.grossWeightMg),
        stone: formatGrams(line.stoneWeightMg),
        net: formatGrams(line.netWeightMg),
        rate: money(line.ratePerGramPaise),
        value: money(line.metalValuePaise),
        making: money(line.makingChargePaise),
        total: money(line.lineTotalPaise),
      };
      let x = left;
      for (const column of COLUMNS) {
        doc.text(cells[column.key], x + 2, y, { width: column.width - 4, align: column.align, height: 22, ellipsis: true });
        x += column.width;
      }
      doc.fillColor('#666').fontSize(6.5).text(`${makingText(line)} | rate dated ${dateText(line.rateDate)}`, left + 18, y + 22, { width: 300 });
      doc.fillColor('#000').fontSize(8);
      y += 34;
      doc.moveTo(left, y - 4).lineTo(right, y - 4).lineWidth(0.3).strokeColor('#ccc').stroke();
    }

    if (y > 600) { doc.addPage(); y = 40; }
    y += 6;
    const labelX = right - 230;
    const row = (label, value, bold) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9.5).fillColor('#000');
      doc.text(label, labelX, y, { width: 130 });
      doc.text(value, labelX + 130, y, { width: 100, align: 'right' });
      y += bold ? 18 : 14;
    };
    row('Items total', `Rs. ${money(invoice.itemsTotalPaise)}`);
    if (invoice.discountPaise > 0) row('Discount', `- Rs. ${money(invoice.discountPaise)}`);
    if (invoice.otherChargesPaise > 0) row('Other charges', `Rs. ${money(invoice.otherChargesPaise)}`);
    if (invoice.taxAmountPaise > 0) row('Tax', `Rs. ${money(invoice.taxAmountPaise)}`);
    row('Invoice total', `Rs. ${money(invoice.totalPaise)}`, true);
    if (invoice.exchangeCreditPaise > 0) row('Old gold credit', `- Rs. ${money(invoice.exchangeCreditPaise)}`);
    if (invoice.advanceAppliedPaise > 0) row('Advance applied', `- Rs. ${money(invoice.advanceAppliedPaise)}`);
    row('Amount received', `Rs. ${money(invoice.receivedPaise)}`);
    row(invoice.status === 'cancelled' ? 'Balance' : 'Balance due', `Rs. ${money(invoice.balancePaise)}`, true);

    const paymentLines = payments.map((payment) => `${dateText(payment.paidOn)}: ${payment.direction === 'out' ? 'Refund' : 'Received'} Rs. ${money(payment.amountPaise)} by ${payment.method.replace('_', ' ')}`);
    if (paymentLines.length || invoice.notes || invoice.cancelReason) {
      y += 8;
      doc.font('Helvetica-Bold').fontSize(9).text('Payments and notes', left, y);
      y += 13;
      doc.font('Helvetica').fontSize(9);
      for (const text of [...paymentLines, ...(invoice.notes ? [`Notes: ${invoice.notes}`] : []), ...(invoice.cancelReason ? [`Cancelled: ${invoice.cancelReason}`] : [])]) {
        doc.text(text, left, y, { width: 300 });
        y += 13;
      }
    }

    doc.font('Helvetica').fontSize(8).fillColor('#777').text('Thank you for your business.', left, 780, { width: contentWidth, align: 'center' });
    doc.end();
  });
}

module.exports = { renderInvoicePdf };
