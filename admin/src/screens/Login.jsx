import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import { request } from "../utils/api/axios";
import LocalStorageService from "../utils/api/localStorage";
import { Notice, errorText } from "../ui/kit";
import { ThemeToggle } from "../ui/AppShell";

const phoneSchema = z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number starting with 6 to 9.");
const codeSchema = z.string().regex(/^\d{4}$/, "Enter all 4 digits of the code.");
const CODE_LENGTH = 4;
const RESEND_AFTER = 30;

const roleOf = (token) => {
  try {
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role;
  } catch {
    return null;
  }
};

// One box per digit. Typing moves forward, Backspace moves back, pasting fills every box.
const CodeInput = ({ value, onChange, invalid }) => {
  const refs = useRef([]);
  const digits = Array.from({ length: CODE_LENGTH }, (_, i) => value[i] || "");
  useEffect(() => { refs.current[0]?.focus(); }, []);

  const write = (index, text) => {
    const clean = text.replace(/\D/g, "");
    if (!clean) return;
    const next = digits.slice();
    clean.slice(0, CODE_LENGTH - index).split("").forEach((d, offset) => { next[index + offset] = d; });
    onChange(next.join(""));
    refs.current[Math.min(index + clean.length, CODE_LENGTH - 1)]?.focus();
  };

  const onKeyDown = (index, event) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      const next = digits.slice();
      if (next[index]) next[index] = "";
      else if (index > 0) { next[index - 1] = ""; refs.current[index - 1]?.focus(); }
      onChange(next.join(""));
    } else if (event.key === "ArrowLeft" && index > 0) refs.current[index - 1]?.focus();
    else if (event.key === "ArrowRight" && index < CODE_LENGTH - 1) refs.current[index + 1]?.focus();
  };

  return (
    <div className="code-boxes" role="group" aria-labelledby="code-label">
      {digits.map((digit, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} className="input code-box" inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={CODE_LENGTH} value={digit}
          aria-label={`Digit ${i + 1} of ${CODE_LENGTH}`} aria-invalid={invalid ? "true" : undefined}
          onChange={(e) => write(i, e.target.value.slice(-1))}
          onPaste={(e) => { e.preventDefault(); write(i, e.clipboardData.getData("text")); }}
          onKeyDown={(e) => onKeyDown(i, e)} onFocus={(e) => e.target.select()} />
      ))}
    </div>
  );
};

const Login = ({ theme, toggleTheme }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState(location.state?.denied ? "That account doesn't have admin access." : "");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (!wait) return undefined;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const requestCode = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await request.post("/auth/registermobile", { phonenumber: phone });
      // Shown only because SMS delivery isn't connected on the server yet.
      setDevCode(data?.otp ? String(data.otp) : "");
      setCode("");
      setStep("code");
      setWait(RESEND_AFTER);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = (event) => {
    event.preventDefault();
    const result = phoneSchema.safeParse(phone);
    setFieldError(result.success ? "" : result.error.issues[0].message);
    if (result.success) requestCode();
  };

  const verify = async (event) => {
    event.preventDefault();
    const result = codeSchema.safeParse(code);
    setFieldError(result.success ? "" : result.error.issues[0].message);
    if (!result.success) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await request.put("/auth/otpverify", { phoneNumber: phone, otp: code });
      if (roleOf(data.RefreshToken) !== "ADMIN") {
        // Signed in, but not an admin: discard the tokens so nothing is stored.
        await request.post("/auth/logout", { refreshToken: data.RefreshToken }).catch(() => {});
        setError("That account doesn't have admin access. Ask an existing admin to change its role.");
        setStep("phone");
        return;
      }
      LocalStorageService.setToken(data);
      window.localStorage.setItem("adminName", data?.user?.name || `Admin ••${phone.slice(-4)}`);
      navigate(location.state?.from || "/", { replace: true });
    } catch (err) {
      setError(errorText(err));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const back = () => { setStep("phone"); setCode(""); setError(""); setFieldError(""); };

  return (
    <div className="auth">
      <aside className="auth-brand" aria-label="About this console">
        <p className="auth-mark">Myntra Clone</p>
        <div>
          <h2>Store console</h2>
          <p>Where the team runs the store day to day.</p>
          <ul>
            <li>Pack, ship and cancel orders</li>
            <li>Approve returns and retry failed refunds</li>
            <li>Edit products, sizes and stock</li>
            <li>Schedule sales and coupons</li>
          </ul>
        </div>
        <p className="auth-foot">Admin accounts only</p>
      </aside>

      <main className="auth-main">
        <div className="auth-top">
          <ThemeToggle theme={theme} toggle={toggleTheme} />
        </div>
        <div className="auth-form">
          <p className="auth-step">{step === "phone" ? "Step 1 of 2" : "Step 2 of 2"}</p>
          <h1>{step === "phone" ? "Sign in" : "Check your phone"}</h1>
          <p className="auth-lead">
            {step === "phone"
              ? "We'll send a one-time code to the mobile number on your admin account."
              : <>Enter the 4-digit code sent to <strong>{`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`}</strong>.</>}
          </p>

          <Notice message={error} tone="error" />

          {step === "phone" ? (
            <form onSubmit={sendCode} noValidate>
              <div className={`field${fieldError ? " field-invalid" : ""}`}>
                <label htmlFor="phone">Mobile number</label>
                <div className="phone-input">
                  <span aria-hidden="true">+91</span>
                  <input id="phone" className="input" inputMode="numeric" autoComplete="tel-national" maxLength={10}
                    value={phone} autoFocus aria-invalid={fieldError ? "true" : undefined}
                    aria-describedby={fieldError ? "phone-error" : undefined}
                    onChange={(e) => { setPhone(e.target.value.replace(/\D/g, "")); setFieldError(""); }} />
                </div>
                {fieldError ? <small className="field-error" id="phone-error">{fieldError}</small> : null}
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? "Sending code..." : "Send code"}
              </button>
            </form>
          ) : (
            <form onSubmit={verify} noValidate>
              {devCode ? (
                <div className="dev-code" role="status">
                  <span>SMS isn't connected yet, so the server returned the code:</span>
                  <button type="button" className="btn btn-sm" onClick={() => { setCode(devCode); setFieldError(""); }}>{`Use ${devCode}`}</button>
                </div>
              ) : null}
              <div className={`field${fieldError ? " field-invalid" : ""}`}>
                <span id="code-label" className="field-label">One-time code</span>
                <CodeInput value={code} onChange={(v) => { setCode(v); setFieldError(""); }} invalid={Boolean(fieldError)} />
                {fieldError ? <small className="field-error">{fieldError}</small> : null}
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? "Checking..." : "Sign in"}
              </button>
              <div className="auth-links">
                <button type="button" className="link-btn" onClick={back}>Change number</button>
                <button type="button" className="link-btn" disabled={wait > 0 || busy} onClick={requestCode}>
                  {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};

export default Login;
