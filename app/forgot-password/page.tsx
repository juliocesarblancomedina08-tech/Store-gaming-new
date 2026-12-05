
"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function ForgotPasswordPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    setError("");
    setSuccess("");

    if (!email.trim()) {
      setError("Introduce tu correo electrónico.");
      return;
    }

    setLoading(true);

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: `${window.location.origin}/reset-password`,
        }
      );

      if (error) {
        setError(error.message);
        return;
      }

      setSuccess(
        "Si el correo está registrado, recibirás un enlace para restablecer tu contraseña."
      );
    } catch {
      setError("Ocurrió un error. Inténtalo nuevamente.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-background" />

      <section className="auth-card">
        <button
          type="button"
          className="back-button"
          onClick={() => router.push("/login")}
        >
          ← VOLVER
        </button>

        <div className="auth-logo">
          🎮
        </div>

        <p className="auth-small">
          STORE GAMING
        </p>

        <h1 className="auth-title">
          RECUPERAR <span>CONTRASEÑA</span>
        </h1>

        <p className="auth-description">
          Introduce el correo electrónico de tu cuenta.
          Te enviaremos un enlace para restablecer tu contraseña.
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label>
            CORREO ELECTRÓNICO

            <div className="input-wrapper">
              <span>✉️</span>

              <input
                type="email"
                placeholder="ejemplo@correo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>
          </label>

          {error && (
            <div className="auth-error">
              {error}
            </div>
          )}

          {success && (
            <div className="auth-success">
              {success}
            </div>
          )}

          <button
            type="submit"
            className="auth-submit"
            disabled={loading}
          >
            {loading
              ? "ENVIANDO..."
              : "ENVIAR ENLACE DE RECUPERACIÓN"}
          </button>
        </form>

        <div className="auth-divider">
          <span />
          O
          <span />
        </div>

        <p className="auth-register-text">
          ¿Ya tienes una cuenta?
        </p>

        <button
          type="button"
          className="auth-register-button"
          onClick={() => router.push("/login")}
        >
          INICIAR SESIÓN
        </button>
      </section>
    </main>
  );
}
