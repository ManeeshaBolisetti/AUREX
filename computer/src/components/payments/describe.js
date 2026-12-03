export const METHOD_NAMES = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', other: 'Other' }

// What kind of money movement a payment row is, in words.
export function paymentKind(payment) {
  if (payment.reversesPaymentId) return 'Reversal'
  if (payment.supplierId) return payment.direction === 'out' ? 'Paid to supplier' : 'From supplier'
  if (payment.purpose === 'advance') return 'Advance'
  if (payment.purpose === 'refund') return 'Refund'
  return 'Payment'
}
