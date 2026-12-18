import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from '@/context/AuthContext';
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister';
import Footer from '@/app/Footer';
import ClientLayout from '@/app/ClientLayout';
import HomeContent from '@/app/HomeContent';
import AccountContent from '@/app/account/AccountContent';
import VaultContent from '@/app/securecontent/VaultContent';
import TemporaryLinkContent from '@/app/temporarycontent/TemporaryLinkContent';
import SecureLinkViewContent from '@/app/securelinkview/[id]/SecureLinkViewContent';
import PasswordLostContent from '@/app/passwordlost/PasswordLostContent';
import PasswordRenewForm from '@/app/passwordrenew/PasswordRenewForm';
import PasswordChangeContent from '@/app/passwordchange/PasswordChangeContent';
import ConfidentialityRulesContent from '@/app/confidentiality-rules/ConfidentialityRulesContent';
import GeneralConditionsContent from '@/app/general-conditions/GeneralConditionsContent';

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Securaised - Secure Password Keeper & Secret Sharing',
  '/account': 'My Account',
  '/securecontent': 'Secure Vault',
  '/temporarycontent': 'Temporary Link',
  '/passwordlost': 'Forgot Password',
  '/passwordrenew': 'Reset Password',
  '/passwordchange': 'Change Password',
  '/confidentiality-rules': 'Confidentiality Rules',
  '/general-conditions': 'General Conditions',
};

function RouteTitleSync() {
  const { pathname } = useLocation();

  useEffect(() => {
    if (pathname.startsWith('/securelinkview/')) {
      document.title = 'Secure Link';
      return;
    }
    document.title = ROUTE_TITLES[pathname] ?? 'Securaised';
  }, [pathname]);

  return null;
}

function PasswordRenewPage() {
  return (
    <ClientLayout isLoading={false}>
      <main className="container mx-auto p-4 max-w-md">
        <h1 className="text-2xl font-bold mb-6">Set New Password</h1>
        <PasswordRenewForm />
      </main>
    </ClientLayout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <RouteTitleSync />
      <ServiceWorkerRegister />
      <AuthProvider>
        <Routes>
          <Route path="/" element={<HomeContent />} />
          <Route path="/account" element={<AccountContent />} />
          <Route path="/securecontent" element={<VaultContent />} />
          <Route path="/temporarycontent" element={<TemporaryLinkContent />} />
          <Route path="/securelinkview/:id" element={<SecureLinkViewContent />} />
          <Route path="/passwordlost" element={<PasswordLostContent />} />
          <Route path="/passwordrenew" element={<PasswordRenewPage />} />
          <Route path="/passwordchange" element={<PasswordChangeContent />} />
          <Route path="/confidentiality-rules" element={<ConfidentialityRulesContent />} />
          <Route path="/general-conditions" element={<GeneralConditionsContent />} />
          <Route path="*" element={<HomeContent />} />
        </Routes>
      </AuthProvider>
      <Footer />
    </BrowserRouter>
  );
}
