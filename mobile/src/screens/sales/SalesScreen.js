import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Chip from '../../components/Chip';
import CustomersSection from './CustomersSection';
import { EstimatesSection, InvoicesSection } from './DocumentScreens';
import OrdersSection from './OrdersSection';
import PaymentsSection from './PaymentsSection';

const SECTIONS = ['Invoices', 'Estimates', 'Orders', 'Payments', 'Customers'];

// The Sales tab: invoices, estimates, orders, payments and customers, all read from the shop computer
// while connected. The phone only shows them; they are made and changed on the shop computer.
export default function SalesScreen() {
  const [section, setSection] = useState('Invoices');
  const chips = (
    <View style={styles.chips}>
      {SECTIONS.map((name) => <Chip key={name} label={name} selected={section === name} onPress={() => setSection(name)} />)}
    </View>
  );
  if (section === 'Estimates') return <EstimatesSection chips={chips} />;
  if (section === 'Orders') return <OrdersSection chips={chips} />;
  if (section === 'Payments') return <PaymentsSection chips={chips} />;
  if (section === 'Customers') return <CustomersSection chips={chips} />;
  return <InvoicesSection chips={chips} />;
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
