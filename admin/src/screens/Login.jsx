import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { request } from "../utils/api/axios";
import LocalStorageService from "../utils/api/localStorage";
import { Field, Notice, errorText } from "../ui/kit";

const roleOf = (token) => {
  try {
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role;
  } catch {
    return null;
  }
};

const Login = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState("phone");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [devCode, setDevCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(location.state?.denied ? "This account doesn't have admin access." : "");

  const sendCode = async (event) => {
    event.preventDefault();
    if (!/^\d{10}$/.test(phone)) {
      setError("Enter your 10-digit mobile number.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await request.post("/auth/registermobile", { phonenumber: phone });
      // The server returns the code while SMS delivery isn't set up.
      setDevCode(data?.otp ? String(data.otp) : "");
      setStep("code");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await request.put("/auth/otpverify", { phoneNumber: phone, otp });
      if (roleOf(data.RefreshToken) !== "ADMIN") {
        setError("This account doesn't have admin access. Ask an existing admin to grant it.");
        setStep("phone");
        setOtp("");
        return;
      }
      LocalStorageService.setToken(data);
      window.localStorage.setItem("adminName", data?.user?.name || phone.slice(-4).padStart(10, "•"));
      navigate(location.state?.from || "/", { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <section className="panel login-card" aria-labelledby="login-title">
        <div className="panel-body">
          <p className="brand">Myntra Clone · Admin</p>
          <h1 id="login-title">{step === "phone" ? "Sign in to the console" : "Enter your code"}</h1>
          <p className="hint" style={{ marginBottom: 18 }}>
            {step === "phone"
              ? "Only accounts with the admin role can sign in."
              : `We sent a one-time code to ${phone}.`}
          </p>
          <Notice message={error} tone="error" />
          {step === "phone" ? (
            <form onSubmit={sendCode} className="stack">
              <Field label="Mobile number">
                <input className="input" inputMode="numeric" autoComplete="tel-national" maxLength={10}
                  value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} autoFocus required />
              </Field>
              <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: "100%" }}>
                {busy ? "Sending code..." : "Send code"}
              </button>
            </form>
          ) : (
            <form onSubmit={verify} className="stack">
              {devCode ? <Notice tone="info" message={`Development code: ${devCode} (shown because SMS isn't set up).`} /> : null}
              <Field label="One-time code">
                <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                  value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} autoFocus required />
              </Field>
              <button type="submit" className="btn btn-primary" disabled={busy || !otp} style={{ width: "100%" }}>
                {busy ? "Checking..." : "Sign in"}
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => { setStep("phone"); setOtp(""); setError(""); }}>
                Use a different number
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
};

export default Login;
