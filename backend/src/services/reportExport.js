const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

// How a value is stored in an Excel cell: real numbers and dates (so the sheet can be added up
// and sorted), with the number format that shows them the way the screen does.
function excelCell(column, value, shown) {
  if (value === null || value === undefined || value === '') return { value: null };
  if (column.type === 'money' && typeof value === 'number') return { value: value / 100, numFmt: '#,##0.00' };
  if (column.type === 'weight' && typeof value === 'number') return { value: value / 1000, numFmt: '0.000' };
  if (column.type === 'percent' && typeof value === 'number') return { value: value / 10000, numFmt: '0.00%' };
  if (column.type === 'int' && typeof value === 'number') return { value, numFmt: '0' };
  const match = column.type === 'date' ? DATE_PATTERN.exec(value) : null;
  if (match) return { value: new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))), numFmt: 'd mmm yyyy' };
  return { value: shown };
}

const isNumber = (column) => ['money', 'weight', 'percent', 'int'].includes(column.type);

// Makes the Excel file (.xlsx) for a report table. Returns a Buffer.
async function renderXlsx(table, { shopName = 'AUREX' } = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = shopName;
  const sheet = workbook.addWorksheet(table.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));

  sheet.addRow([`${shopName} - ${table.title}`]).font = { bold: true, size: 14 };
  sheet.addRow([table.subtitle]);
  sheet.addRow([]);
  const header = sheet.addRow(table.columns.map((column) => column.title));
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFE6CF' } };
    cell.alignment = { horizontal: 'left', vertical: 'middle' };
  });
  sheet.views = [{ state: 'frozen', ySplit: 4 }];

  const addData = (row, shownRow, { bold = false, total = false } = {}) => {
    const added = sheet.addRow([]);
    table.columns.forEach((column, index) => {
      const cell = added.getCell(index + 1);
      const { value, numFmt } = excelCell(column, row[column.key], shownRow[index]);
      cell.value = value;
      if (numFmt) cell.numFmt = numFmt;
      if (isNumber(column)) cell.alignment = { horizontal: 'right' };
      if (bold || total) cell.font = { bold: true };
      if (total) cell.border = { top: { style: 'thin' } };
    });
  };
  table.rows.forEach((row, index) => addData(row, table.display[index], { bold: table.bold[index] }));
  if (table.totals) addData(table.totals, table.totalsDisplay, { total: true });

  if (table.notes.length > 0) sheet.addRow([]);
  table.notes.forEach((note) => { sheet.addRow([note]).font = { italic: true, color: { argb: 'FF6B6558' } }; });

  table.columns.forEach((column, index) => {
    const longest = Math.max(column.title.length, ...table.display.map((row) => row[index].length), table.totalsDisplay ? table.totalsDisplay[index].length : 0);
    sheet.getColumn(index + 1).width = Math.min(Math.max(longest + 2, 8), column.wide ? 60 : 32);
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

const WEIGHT_OF = { money: 1.2, weight: 1, int: 0.8, percent: 0.8, date: 1.1, datetime: 1.5, text: 1.5 };
const columnWeight = (column) => (column.wide ? 3 : WEIGHT_OF[column.type]);

// Makes the PDF for a report table. The text is the same text the screen shows. Long text wraps
// onto more lines instead of being cut off, and the header repeats on every page.
function renderPdf(table, { shopName = 'AUREX' } = {}) {
  return new Promise((resolve, reject) => {
    // Not compressed, so the file is simple and its text can be checked in tests.
    const doc = new PDFDocument({ size: 'A4', layout: table.columns.length > 6 ? 'landscape' : 'portrait', margin: 32, compress: false, info: { Title: `${table.title} - ${table.subtitle}`, Author: shopName } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const bottom = doc.page.height - doc.page.margins.bottom;
    const totalWeight = table.columns.reduce((sum, column) => sum + columnWeight(column), 0);
    const widths = table.columns.map((column) => (width * columnWeight(column)) / totalWeight);
    const offsets = widths.map((_, index) => left + widths.slice(0, index).reduce((sum, w) => sum + w, 0));
    const FONT = 8;
    const PAD = 3;

    doc.font('Helvetica-Bold').fontSize(15).text(`${shopName} - ${table.title}`, left, 32);
    doc.font('Helvetica').fontSize(10).fillColor('#555').text(table.subtitle, left, doc.y + 2);
    doc.fillColor('#000');
    let y = doc.y + 12;

    const rowHeight = (cells, font) => {
      doc.font(font).fontSize(FONT);
      return Math.max(...cells.map((text, index) => doc.heightOfString(text, { width: widths[index] - PAD * 2 }))) + PAD * 2;
    };
    const drawRow = (cells, { font = 'Helvetica', fill, line } = {}) => {
      const height = rowHeight(cells, font);
      if (y + height > bottom) {
        doc.addPage();
        y = doc.page.margins.top;
        drawRow(table.columns.map((column) => column.title), { font: 'Helvetica-Bold', fill: '#efe6cf' });
      }
      if (fill) doc.rect(left, y, width, height).fill(fill).fillColor('#000');
      if (line) doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.6).stroke('#000');
      doc.font(font).fontSize(FONT);
      cells.forEach((text, index) => {
        doc.text(text, offsets[index] + PAD, y + PAD, { width: widths[index] - PAD * 2, align: isNumber(table.columns[index]) ? 'right' : 'left' });
      });
      y += height;
    };

    drawRow(table.columns.map((column) => column.title), { font: 'Helvetica-Bold', fill: '#efe6cf' });
    table.display.forEach((cells, index) => drawRow(cells, { font: table.bold[index] ? 'Helvetica-Bold' : 'Helvetica' }));
    if (table.totalsDisplay) drawRow(table.totalsDisplay, { font: 'Helvetica-Bold', line: true });

    y += 8;
    doc.font('Helvetica-Oblique').fontSize(8).fillColor('#555');
    table.notes.forEach((note) => {
      if (y + 24 > bottom) { doc.addPage(); y = doc.page.margins.top; }
      doc.text(note, left, y, { width });
      y = doc.y + 3;
    });
    doc.end();
  });
}

module.exports = { renderXlsx, renderPdf };
