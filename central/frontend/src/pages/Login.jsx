import { useEffect, useRef, useState } from "react";
import { ArrowRight, CircleAlert, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { BrandMark } from "../components/BrandMark.jsx";
import { api } from "../services/client.js";
import "../styles/Login.css";

function loginFailure(status) {
  switch (status) {
    case 401:
      return ["Email ou palavra-passe incorretos", "Confirma os dois dados e tenta novamente."];
    case 429:
      return ["Demasiadas tentativas", "Aguarda alguns minutos antes de voltar a tentar."];
    default:
      return ["Serviço de autenticação indisponível", "Verifica a ligação e volta a tentar."];
  }
}

export function Login({ onLogin, sessionStatus, themeControl }) {
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const feedback = useRef(null);

  useEffect(() => {
    if (failure) feedback.current?.focus();
  }, [failure]);

  function correctField(event) {
    const { name } = event.currentTarget;
    if (fieldErrors[name]) setFieldErrors({ ...fieldErrors, [name]: "" });
    if (failure) setFailure(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const emailInput = form.elements.namedItem("email");
    const passwordInput = form.elements.namedItem("password");
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const errors = {};

    if (!email) errors.email = "Introduz o teu email.";
    else if (email.length > 120) errors.email = "O email pode ter até 120 caracteres.";
    else if (emailInput.validity.typeMismatch)
      errors.email = "Introduz um email válido, como nome@exemplo.pt.";
    if (!password) errors.password = "Introduz a tua palavra-passe.";
    else if (password.length > 200) errors.password = "A palavra-passe pode ter até 200 caracteres.";

    setFieldErrors(errors);
    setFailure(null);
    if (errors.email || errors.password) {
      (errors.email ? emailInput : passwordInput).focus();
      return;
    }

    setShowPassword(false);
    setBusy(true);
    try {
      onLogin(await api("auth/login", { email, password }, { signal: AbortSignal.timeout(15000) }));
    } catch (error) {
      setFailure(loginFailure(error.status));
    } finally {
      setBusy(false);
    }
  }

  const checking = sessionStatus === "checking";

  return (
    <main className="login-page lg-scope">
      <section className="login-editorial" aria-labelledby="login-editorial-title">
        <div className="guardian-wordmark login-wordmark">
          <BrandMark size={60} />
          <span>LoRa Guardian</span>
        </div>
        <div className="login-editorial-copy">
          <h2 id="login-editorial-title">Cada ocorrência.<br />No seu contexto.</h2>
          <p>Técnicos, posições e contacto.<br />Informação organizada para coordenar a resposta.</p>
        </div>
        <dl className="login-register">
          <div><dt>Ocorrência</dt><dd>Tipo e estado do incidente</dd></div>
          <div><dt>Posição</dt><dd>GPS, fix e idade da leitura</dd></div>
          <div><dt>Contacto</dt><dd>Último heartbeat recebido</dd></div>
        </dl>
      </section>
      <section className="login-card" aria-labelledby="login-heading">
        <div className="login-header">
          <span>Central de operação</span>
          {themeControl}
        </div>

        <h1 id="login-heading">Iniciar sessão</h1>
        {checking ? (
          <p className="login-check" role="status"><LoaderCircle className="login-spinner" size={18} aria-hidden="true" /> A verificar a sessão…</p>
        ) : (
          <>
            <p className="login-description">Usa o email e a palavra-passe da tua conta.</p>

            {sessionStatus === "unavailable" && !failure && (
              <p className="login-feedback" role="status">Não foi possível verificar a sessão anterior. Podes voltar a iniciar sessão.</p>
            )}

            <form className="login-form" noValidate onSubmit={submit}>
              <div className="login-field">
                <label htmlFor="login-email">Email</label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  readOnly={busy}
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
                  onChange={correctField}
                />
                {fieldErrors.email && <p id="login-email-error" className="login-field-error" role="alert">{fieldErrors.email}</p>}
              </div>
              <div className="login-field">
                <label htmlFor="login-password">Palavra-passe</label>
                <div className="login-password">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    readOnly={busy}
                    aria-invalid={fieldErrors.password ? true : undefined}
                    aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
                    onChange={correctField}
                  />
                  <button
                    type="button"
                    className="login-password-toggle"
                    aria-label={showPassword ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}
                    aria-controls="login-password"
                    disabled={busy}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
                {fieldErrors.password && <p id="login-password-error" className="login-field-error" role="alert">{fieldErrors.password}</p>}
              </div>

              {failure && (
                <div className="login-feedback" ref={feedback} tabIndex={-1} role="group" aria-labelledby="login-error-title" aria-describedby="login-error-message">
                  <CircleAlert size={19} aria-hidden="true" />
                  <div>
                    <strong id="login-error-title">{failure[0]}</strong>
                    <p id="login-error-message">{failure[1]}</p>
                  </div>
                </div>
              )}

              <button className="primary lg-button login-submit" type="submit" aria-disabled={busy}>
                <span>{busy ? "A entrar…" : "Entrar"}</span>
                {busy ? <LoaderCircle className="login-spinner" size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
              </button>
              <span className="sr-only" role="status">{busy ? "A verificar os dados de acesso." : ""}</span>
            </form>

            <details className="login-help">
              <summary>Precisas de ajuda para entrar?</summary>
              <p>Se precisares de uma conta ou de recuperar o acesso, contacta quem administra o LoRa Guardian.</p>
            </details>
          </>
        )}
      </section>
    </main>
  );
}
