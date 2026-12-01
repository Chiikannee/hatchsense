import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(null);          // { user, device }
  const [loading, setLoading] = useState(!!getToken());

  const logout = useCallback(() => { setToken(null); setMe(null); }, []);

  useEffect(() => {
    if (getToken()) {
      api('/auth/me').then(setMe).catch(() => setToken(null)).finally(() => setLoading(false));
    }
    window.addEventListener('hs-logout', logout);
    return () => window.removeEventListener('hs-logout', logout);
  }, [logout]);

  // login / register / demo all return { token }; then we load the profile
  const start = async (path, body) => {
    const s = await api(path, { method: 'POST', body });
    setToken(s.token);
    setMe(await api('/auth/me'));
  };

  return (
    <Ctx.Provider value={{
      me, loading, logout,
      login: (email, password) => start('/auth/login', { email, password }),
      register: (b) => start('/auth/register', b),
      demo: () => start('/auth/demo'),
    }}>
      {children}
    </Ctx.Provider>
  );
}
