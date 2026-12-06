"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { api } from "./api";

type User = { id: string; email: string; name: string; role: string };

type AuthState = {
  user: User | null;
  token: string | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<string | null>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const refreshToken = sessionStorage.getItem("pb_refresh");
    if (!refreshToken) {
      setReady(true);
      return;
    }
    api("/auth/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken }) })
      .then((result) => {
        if (!result.ok) {
          sessionStorage.removeItem("pb_refresh");
          return;
        }
        sessionStorage.setItem("pb_refresh", result.data.refreshToken);
        setToken(result.data.accessToken);
        setUser(result.data.user);
      })
      .finally(() => setReady(true));
  }, []);

  async function login(email: string, password: string) {
    const result = await api("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!result.ok) return result.data?.error?.message ?? "Gagal masuk";
    sessionStorage.setItem("pb_refresh", result.data.refreshToken);
    setToken(result.data.accessToken);
    setUser(result.data.user);
    return null;
  }

  async function logout() {
    const refreshToken = sessionStorage.getItem("pb_refresh");
    if (token && refreshToken) {
      await api("/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      }, token);
    }
    sessionStorage.removeItem("pb_refresh");
    setToken(null);
    setUser(null);
  }

  return <AuthContext.Provider value={{ user, token, ready, login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider hilang");
  return value;
}
