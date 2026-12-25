import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuthStore } from "../store/authStore";
import { Logo } from "../components/Logo";
import { LegalFooter } from "../components/LegalFooter";
import { WakingNotice } from "../components/WakingNotice";
import type { ChatMode, Gender } from "../lib/types";

const GENDERS: { value: Gender; label: string }[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
];

const NAMES = ["WildKnight", "NeonOcean", "MysticMoon", "SilentStar", "RapidRiver", "GoldenEcho", "VelvetSky", "CosmicFox"];
const randomName = () => `${NAMES[Math.floor(Math.random() * NAMES.length)]}${Math.floor(10 + Math.random() * 90)}`;

export default function Guest() {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const guest = useAuthStore((s) => s.guest);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const [ageOk, setAgeOk] = useState<boolean | null>(null);
  const [username, setUsername] = useState(randomName);
  const [gender, setGender] = useState<Gender>("male");
  const [mode, setMode] = useState<ChatMode>("video");

  if (token) return <Navigate to="/chat" replace />;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await guest({ ageConfirmed: true, username: username.trim(), gender, country: "IN" });
      localStorage.setItem("noirchat.mode", mode);
      navigate(`/chat?mode=${mode}`);
    } catch {
      // The store holds the message.
    }
  };

  return (
    <div className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="w-full max-w-[380px]">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <div className="rounded-2xl bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.06),0_8px_24px_rgba(15,23,42,0.06)]">
          {ageOk === null ? (
            <div className="space-y-4 text-center">
              <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">18+ only</p>
              <h1 className="text-2xl font-semibold tracking-tight text-ink-900">Are you 18 or older?</h1>
              <p className="text-sm leading-relaxed text-ink-500">NoirChat is for adults only. Please confirm your age to continue.</p>
              <button type="button" onClick={() => setAgeOk(true)} className="w-full rounded-xl bg-brand-500 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-600">Yes, I am 18+</button>
              <button type="button" onClick={() => setAgeOk(false)} className="w-full rounded-xl bg-ink-100 py-3 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-200">No, I am under 18</button>
            </div>
          ) : ageOk === false ? (
            <div className="space-y-3 text-center">
              <h1 className="text-xl font-semibold text-ink-900">You cannot enter yet</h1>
              <p className="text-sm leading-relaxed text-ink-500">NoirChat is only for people aged 18 or older.</p>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-ink-900">Pick your name</h1>
                <p className="mt-1 text-sm text-ink-500">No email or password. Just continue and start chatting.</p>
              </div>
              <div>
                <label htmlFor="username" className="mb-1.5 block text-sm font-medium text-ink-700">Username</label>
                <div className="flex gap-2">
                  <input id="username" required minLength={3} maxLength={20} pattern="[a-zA-Z0-9_]+" title="Letters, numbers and underscores only" value={username} onChange={(e) => setUsername(e.target.value)} className="min-w-0 flex-1 rounded-xl bg-ink-100 px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-500" />
                  <button type="button" aria-label="Random username" title="Random username" onClick={() => setUsername(randomName())} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-700 transition-colors hover:bg-ink-200">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8.5" cy="8.5" r="1" fill="currentColor" /><circle cx="15.5" cy="15.5" r="1" fill="currentColor" /><circle cx="15.5" cy="8.5" r="1" fill="currentColor" /><circle cx="8.5" cy="15.5" r="1" fill="currentColor" /></svg>
                  </button>
                </div>
              </div>
              <fieldset>
                <legend className="mb-1.5 block text-sm font-medium text-ink-700">Gender</legend>
                <div className="grid grid-cols-3 gap-2">
                  {GENDERS.map((option) => (
                    <button key={option.value} type="button" onClick={() => setGender(option.value)} className={`rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${gender === option.value ? "bg-brand-500 text-white" : "bg-ink-100 text-ink-700 hover:bg-ink-200"}`}>{option.label}</button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-2 block text-sm font-medium text-ink-700">Choose how to chat</legend>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" aria-pressed={mode === "video"} onClick={() => setMode("video")} className={`rounded-2xl p-4 text-left ring-2 transition ${mode === "video" ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-ink-900 ring-ink-200 hover:ring-brand-300"}`}>
                    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="6" width="13" height="12" rx="2.5" /><path d="m15 11 7-4v10l-7-4z" /></svg>
                    <span className="mt-2 block text-base font-bold">Video Chat</span>
                    <span className={`mt-1 block text-xs leading-snug ${mode === "video" ? "text-white/85" : "text-ink-500"}`}>One-to-one with camera</span>
                  </button>
                  <button type="button" aria-pressed={mode === "text"} onClick={() => setMode("text")} className={`rounded-2xl p-4 text-left ring-2 transition ${mode === "text" ? "bg-brand-500 text-white ring-brand-500" : "bg-white text-ink-900 ring-ink-200 hover:ring-brand-300"}`}>
                    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z" /><path d="M8 10h8M8 13.5h5" /></svg>
                    <span className="mt-2 block text-base font-bold">Text Chat</span>
                    <span className={`mt-1 block text-xs leading-snug ${mode === "text" ? "text-white/85" : "text-ink-500"}`}>One-to-one, no camera</span>
                  </button>
                </div>
              </fieldset>
              {error && <p className="text-sm text-danger-500">{error}</p>}
              <button type="submit" disabled={isLoading} className="w-full rounded-xl bg-brand-500 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:opacity-50">{isLoading ? "Continuing" : "Continue"}</button>
              <p className="text-center text-sm text-ink-500">
                <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">Sign in</Link>
                <span className="mx-2 text-ink-300">·</span>
                <Link to="/register" className="font-medium text-brand-600 hover:text-brand-700">Create account</Link>
              </p>
            </form>
          )}
        </div>
        <WakingNotice />
        <LegalFooter />
      </div>
    </div>
  );
}
