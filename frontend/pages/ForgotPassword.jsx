import React, { useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { ClipLoader } from "react-spinners";
import { backendUrl } from "../src/config";

const ForgotPassword = () => {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSendOtp = async () => {
    if (!email.trim()) return setErr("Enter your email address");
    setLoading(true);
    setErr("");
    setMsg("");
    try {
      const { data } = await axios.post(`${backendUrl}/api/auth/send-otp`, { email: email.trim() });
      setMsg(data.message || "OTP sent to your email");
      setStep(2);
    } catch (error) {
      setErr(error?.response?.data?.message || "Failed to send OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otp.trim()) return setErr("Enter the 4-digit OTP");
    setLoading(true);
    setErr("");
    setMsg("");
    try {
      const { data } = await axios.post(`${backendUrl}/api/auth/verify-otp`, {
        email: email.trim(),
        otp: otp.trim(),
      });
      setMsg(data.message || "OTP verified");
      setStep(3);
    } catch (error) {
      setErr(error?.response?.data?.message || "Invalid or expired OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (newPassword.length < 8) return setErr("Password must be at least 8 characters");
    setLoading(true);
    setErr("");
    setMsg("");
    try {
      await axios.post(`${backendUrl}/api/auth/reset-password`, {
        email: email.trim(),
        newPassword,
      });
      navigate("/login");
    } catch (error) {
      setErr(error?.response?.data?.message || "Failed to reset password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full bg-[#0e0e11] text-white font-sans items-center justify-center px-6">
      <div className="w-full max-w-md bg-[#111115] border border-[#26262b] rounded-2xl p-8">
        <button
          type="button"
          onClick={() => navigate("/login")}
          className="text-xs text-gray-400 hover:text-purple-400 mb-6 inline-flex items-center gap-2 transition"
        >
          ← Back to Sign In
        </button>

        <h1 className="text-2xl font-semibold mb-2">Reset your password</h1>
        <p className="text-gray-400 text-sm mb-6">
          {step === 1 && "Enter your account email to receive a 4-digit verification code."}
          {step === 2 && "Enter the 4-digit OTP sent to your email."}
          {step === 3 && "Choose a new strong password (min 8 characters)."}
        </p>

        <div className="space-y-4">
          {step === 1 && (
            <input
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-[#151519] border border-[#26262b] focus:border-purple-500 rounded-lg px-4 py-3 text-sm outline-none"
            />
          )}

          {step === 2 && (
            <input
              type="text"
              placeholder="Enter 4-digit OTP"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              className="w-full bg-[#151519] border border-[#26262b] focus:border-purple-500 rounded-lg px-4 py-3 text-sm outline-none tracking-widest text-center"
            />
          )}

          {step === 3 && (
            <input
              type="password"
              placeholder="New password (min 8 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full bg-[#151519] border border-[#26262b] focus:border-purple-500 rounded-lg px-4 py-3 text-sm outline-none"
            />
          )}

          {err && (
            <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 p-3 rounded-md">
              {err}
            </div>
          )}
          {msg && (
            <div className="text-sm text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-3 rounded-md">
              {msg}
            </div>
          )}

          <button
            onClick={step === 1 ? handleSendOtp : step === 2 ? handleVerifyOtp : handleResetPassword}
            disabled={loading}
            className="w-full bg-purple-600 hover:bg-purple-500 disabled:opacity-70 text-white text-sm font-medium py-3 rounded-lg transition flex items-center justify-center"
          >
            {loading ? (
              <ClipLoader color="#fff" size={18} />
            ) : step === 1 ? (
              "Send OTP"
            ) : step === 2 ? (
              "Verify OTP"
            ) : (
              "Update Password"
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ForgotPassword;
