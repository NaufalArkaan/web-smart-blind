"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, Lock, Mail, Phone, User } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isSupabasePublicConfigured } from "@/lib/supabase/env";
import { SupabaseSetupState } from "@/components/ui/States";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  if (!isSupabasePublicConfigured()) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f7fb] p-4">
        <SupabaseSetupState />
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (password.length < 6) {
      setError("Kata sandi minimal 6 karakter.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            phone: phone.trim() || null,
          },
        },
      });

      if (signUpError) {
        setError(signUpError.message);
        setLoading(false);
        return;
      }

      if (data.session) {
        router.push("/");
        router.refresh();
      } else {
        setSuccessMessage(
          "Akun berhasil dibuat. Periksa kotak masuk email Anda untuk konfirmasi sebelum masuk."
        );
      }
    } catch {
      setError("Gagal mendaftarkan akun. Periksa koneksi Anda.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0b1f3a] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200/20 bg-white p-7 shadow-xl sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0b1f3a] text-cyan-400">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Smart Blind Stick
            </h1>
            <p className="text-xs text-slate-500">
              Pendaftaran Akun Pendamping
            </p>
          </div>
        </div>

        <h2 className="mt-6 text-xl font-semibold text-slate-900">
          Buat Akun Baru
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Setiap akun hanya dapat mengakses perangkat ESP32 dan data monitoring
          miliknya sendiri.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          {successMessage && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
              {successMessage}
            </div>
          )}

          <div>
            <label
              htmlFor="reg-name"
              className="block text-sm font-medium text-slate-700"
            >
              Nama Lengkap Pendamping
            </label>
            <div className="relative mt-1.5">
              <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="reg-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama lengkap Anda"
                className="w-full rounded-lg border border-slate-300 py-2.5 pr-3.5 pl-9 text-sm text-slate-900 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-phone"
              className="block text-sm font-medium text-slate-700"
            >
              Nomor Telepon (Opsional)
            </label>
            <div className="relative mt-1.5">
              <Phone className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="reg-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="08xxxxxxxxxx"
                className="w-full rounded-lg border border-slate-300 py-2.5 pr-3.5 pl-9 text-sm text-slate-900 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-email"
              className="block text-sm font-medium text-slate-700"
            >
              Email
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="reg-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@email.com"
                className="w-full rounded-lg border border-slate-300 py-2.5 pr-3.5 pl-9 text-sm text-slate-900 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-password"
              className="block text-sm font-medium text-slate-700"
            >
              Kata Sandi
            </label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="reg-password"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full rounded-lg border border-slate-300 py-2.5 pr-3.5 pl-9 text-sm text-slate-900 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#0b1f3a] py-2.5 text-sm font-semibold text-white transition hover:bg-[#112d52] disabled:opacity-60"
          >
            {loading ? "Mendaftarkan..." : "Daftar Akun"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Sudah memiliki akun?{" "}
          <Link
            href="/login"
            className="font-semibold text-cyan-700 hover:text-[#0b1f3a]"
          >
            Masuk di sini
          </Link>
        </p>
      </div>
    </div>
  );
}
