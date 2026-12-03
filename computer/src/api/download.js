import { apiRequest } from './client'

// Fetches a report file (Excel or PDF) from the shop computer and saves it through the browser.
// "query" holds the same choices (dates and so on) that the screen used.
export async function downloadReport(key, format, query) {
  const params = new URLSearchParams(query)
  const blob = await apiRequest(`/api/reports/table/${key}/${format}?${params}`, { responseType: 'blob' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${key}.${format}`
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
