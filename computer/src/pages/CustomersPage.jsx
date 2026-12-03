import { useState } from 'react'
import Notice from '../components/Notice'
import AddCustomerForm from '../components/customers/AddCustomerForm'
import CustomerProfile from '../components/customers/CustomerProfile'
import CustomersPanel from '../components/customers/CustomersPanel'

// Customers: search by name or mobile number, add a customer, and open a customer's account.
export default function CustomersPage() {
  const [customerId, setCustomerId] = useState(null)
  const [created, setCreated] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const changed = () => setReloadKey((key) => key + 1)

  if (customerId) return <CustomerProfile key={customerId} id={customerId} onBack={() => setCustomerId(null)} onChanged={changed} />

  return (
    <>
      <h1>Customers</h1>
      <p className="muted">Every invoice needs a customer. A customer is never deleted: you can switch one off.</p>
      <Notice kind="success">{created && `Saved ${created.name}.`}</Notice>
      <AddCustomerForm onCreated={(customer) => { setCreated(customer); changed() }} />
      <CustomersPanel onOpen={setCustomerId} reloadKey={reloadKey} />
    </>
  )
}
