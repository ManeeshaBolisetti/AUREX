import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import HomeScreen from '../screens/HomeScreen';
import { EstimateTab } from '../screens/EstimateScreen';
import { RatesTab } from '../screens/RatesScreen';
import StockScreen from '../screens/stock/StockScreen';
import SalesScreen from '../screens/sales/SalesScreen';
import AssistantScreen from '../screens/AssistantScreen';
import SettingsScreen from '../screens/SettingsScreen';
import LoginScreen from '../screens/LoginScreen';
import ServerAddressScreen from '../screens/ServerAddressScreen';
import ForcedPasswordScreen from '../screens/ForcedPasswordScreen';
import { LoadingScreen, UnreachableScreen } from '../screens/StateScreens';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.background, primary: colors.goldDark },
};

const icons = {
  Home: ['home', 'home-outline'],
  Rates: ['pricetag', 'pricetag-outline'],
  Stock: ['cube', 'cube-outline'],
  Sales: ['receipt', 'receipt-outline'],
  Estimate: ['calculator', 'calculator-outline'],
  Assistant: ['chatbubbles', 'chatbubbles-outline'],
  Settings: ['settings', 'settings-outline'],
};

// The screens a signed-in person uses. More tabs (Stock, Orders...) are added in later phases.
function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.goldDark,
        tabBarInactiveTintColor: colors.mutedText,
        tabBarIcon: ({ focused, color, size }) => (
          <Ionicons name={icons[route.name][focused ? 0 : 1]} size={size} color={color} />
        ),
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Rates" component={RatesTab} />
      <Tab.Screen name="Stock" component={StockScreen} />
      <Tab.Screen name="Sales" component={SalesScreen} />
      <Tab.Screen name="Estimate" component={EstimateTab} />
      <Tab.Screen name="Assistant" component={AssistantScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

// What a person sees before signing in.
function SignedOutStack() {
  return (
    <Stack.Navigator screenOptions={{ headerTintColor: colors.goldDark, headerStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
      <Stack.Screen name="ServerAddress" component={ServerAddressScreen} options={{ title: 'Shop computer' }} />
    </Stack.Navigator>
  );
}

// Chooses what to show: loading, no connection, sign-in, a forced password change, or the app.
export default function AppNavigator() {
  const { status, user, retry, logout } = useAuth();

  let content;
  if (status === 'loading') content = <LoadingScreen />;
  else if (status === 'unreachable') content = <UnreachableScreen onRetry={retry} onSignOut={logout} />;
  else if (status === 'signedOut') content = <SignedOutStack />;
  else if (user.mustChangePassword) content = <ForcedPasswordScreen />;
  else content = <Tabs />;

  return <NavigationContainer theme={theme}>{content}</NavigationContainer>;
}
