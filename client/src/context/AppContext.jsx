import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);
export const ToastContext = createContext(() => {});

export function useAuth() {
  return useContext(AuthContext);
}

export function useToast() {
  return useContext(ToastContext);
}
