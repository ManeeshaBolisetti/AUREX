import { apiRequest } from '../../api/client'

const safeName = (number) => number.replace(/[^A-Za-z0-9-]/g, '-')

// The invoice PDF is made by the shop computer from the saved invoice each time it is asked for;
// nothing is stored. These fetch it with the sign-in (a plain link could not) and then show or
// save it.
async function fetchPdfUrl(id) {
  const blob = await apiRequest(`/api/invoices/${id}/pdf`, { responseType: 'blob' })
  return URL.createObjectURL(blob)
}

// Opens the PDF in a new tab, where it can be read and printed.
export async function openPdf(id) {
  const url = await fetchPdfUrl(id)
  window.open(url, '_blank')
}

// Saves the PDF as a file named after the invoice number.
export async function downloadPdf(id, number) {
  const url = await fetchPdfUrl(id)
  const link = document.createElement('a')
  link.href = url
  link.download = `${safeName(number)}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
