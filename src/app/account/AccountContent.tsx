'use client';

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deleteMyAccount } from '@/lib/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Lock } from 'lucide-react';
import ClientLayout from '../ClientLayout';
import { ConfirmationModal } from '@/components/ConfirmationModal';
import { useAuth } from '@/context/AuthContext';
import ProtectedRoute from '@/components/ProtectedRoute';

export default function AccountContent() {
  const navigate = useNavigate();
  const { isLoading, setIsAuthenticated } = useAuth();
  const [error, setError] = useState<string>('');
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');

  const handleAccountDeletion = async () => {
    setDeletePassword('');
    setIsDeleteModalOpen(true);
  };

  const confirmAccountDeletion = async () => {
    setIsDeleting(true);
    try {
      // Deletion is irreversible: the server requires the account password
      // in addition to the session cookie.
      const response = await deleteMyAccount(deletePassword);
      if (response.success) {
        setIsAuthenticated(false);
        navigate('/');
      } else {
        setError(response.error || 'Failed to delete account');
        setIsDeleteModalOpen(false);
      }
    } catch (err) {
      console.error('Account deletion failed:', err);
      setError('An error occurred while deleting your account');
      setIsDeleteModalOpen(false);
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return (
      <ClientLayout isLoading={isLoading}>
        <div className="container mx-auto p-4 max-w-2xl">Loading...</div>
      </ClientLayout>
    );
  }

  return (
    <ClientLayout isLoading={isLoading}>
      <ProtectedRoute>
        <main className="container mx-auto p-4 max-w-2xl">
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Link to="/securecontent">
                <Button className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white rounded-lg shadow-md hover:shadow-lg transition-all duration-200">
                  <Lock className="w-4 h-4" />
                  Access Secure Content
                </Button>
              </Link>
              <Link to="/temporarycontent">
                <Button className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white rounded-lg shadow-md hover:shadow-lg transition-all duration-200">
                  <Lock className="w-4 h-4" />
                  Create Temporary Link
                </Button>
              </Link>
              <Link to="/passwordchange">
                <Button className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white rounded-lg shadow-md hover:shadow-lg transition-all duration-200">
                  Change Password
                </Button>
              </Link>
            </div>
            <div className="mt-4 flex gap-4">
              <Button
                onClick={handleAccountDeletion}
                disabled={isDeleting}
                variant="outline"
                className="w-full border-red-500 text-red-500 hover:bg-red-50 hover:border-red-600 hover:text-red-600 rounded-lg py-3 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isDeleting ? 'Deleting...' : 'Delete My Account'}
              </Button>
            </div>
          </div>

          {error && (
            <Alert variant="error" className="mt-4">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <ConfirmationModal
            isOpen={isDeleteModalOpen}
            onClose={() => setIsDeleteModalOpen(false)}
            onConfirm={confirmAccountDeletion}
            title="Delete Account"
            message="Are you sure you want to delete your account? This action cannot be undone and all your data will be permanently removed. Enter your account password to confirm."
            confirmText={isDeleting ? 'Deleting...' : 'Yes, Delete'}
            cancelText="No, Cancel"
          >
            <input
              type="password"
              id="delete-password"
              placeholder="Account password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md bg-white dark:bg-gray-700 dark:text-gray-100 dark:placeholder-gray-400 dark:border-gray-600"
              required
            />
          </ConfirmationModal>
        </main>
      </ProtectedRoute>
    </ClientLayout>
  );
}