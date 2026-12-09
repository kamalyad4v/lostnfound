"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

const signupSchema = z.object({
  name: z.string().min(2, "Full name must be at least 2 characters."),
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  reg_no: z.string().optional(),
  department: z.string().optional(),
});

type LoginValues = z.infer<typeof loginSchema>;
type SignupValues = z.infer<typeof signupSchema>;

function passwordStrength(pw: string): { score: number; label: string; color: string } {
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw)) score += 1;
  if (/[0-9]/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { score: 25, label: "Weak", color: "bg-[var(--red)]" };
  if (score === 2) return { score: 50, label: "Fair", color: "bg-[var(--amber)]" };
  if (score === 3) return { score: 75, label: "Good", color: "bg-[var(--teal)]" };
  return { score: 100, label: "Strong", color: "bg-[var(--green)]" };
}

export function LoginForm({
  returnTo = "/",
  onSuccess,
  onSwitchToSignup,
}: {
  returnTo?: string;
  onSuccess?: () => void;
  onSwitchToSignup?: () => void;
}) {
  const router = useRouter();
  const { setUser } = useAuth();
  const [showPw, setShowPw] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const demoEnabled = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      const user = await apiFetch<User>("/auth/login", {
        method: "POST",
        body: JSON.stringify(values),
      });
      setUser(user);
      toast.success(`Welcome back, ${user.name}!`);
      if (onSuccess) {
        onSuccess();
      } else {
        router.push(returnTo || "/");
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not log in.";
      setServerError(msg);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      {serverError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--red)]/30 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-[var(--red)]"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{serverError}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="login-email" className="text-xs font-semibold text-[var(--fg)]">
          Campus or Personal Email
        </label>
        <Input
          id="login-email"
          type="email"
          autoComplete="email"
          placeholder="aarav@aurora.edu"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "login-email-error" : undefined}
          {...register("email")}
        />
        {errors.email && (
          <p id="login-email-error" className="text-xs text-[var(--red)]">
            {errors.email.message}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="login-password" className="text-xs font-semibold text-[var(--fg)]">
          Password
        </label>
        <div className="relative">
          <Input
            id="login-password"
            type={showPw ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            className="pr-10"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "login-password-error" : undefined}
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPw((s) => !s)}
            aria-label={showPw ? "Hide password" : "Show password"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--fg)] cursor-pointer"
          >
            {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {errors.password && (
          <p id="login-password-error" className="text-xs text-[var(--red)]">
            {errors.password.message}
          </p>
        )}
      </div>

      <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Log in
      </Button>

      {demoEnabled && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-[11px] text-[var(--muted)] space-y-1.5">
          <p className="font-semibold text-[var(--fg)]">Sandbox Demo Quick-Fill (Student):</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setValue("email", "aarav@aurora.edu");
              }}
              className="rounded-lg bg-[var(--card)] border border-[var(--border)] px-2 py-1 font-medium hover:border-[var(--teal)] cursor-pointer"
            >
              Prefill Sample Student Email
            </button>
          </div>
        </div>
      )}

      {onSwitchToSignup && (
        <p className="text-center text-xs text-[var(--muted)]">
          New to campus Lost &amp; Found?{" "}
          <button
            type="button"
            onClick={onSwitchToSignup}
            className="font-semibold text-[var(--teal)] hover:underline cursor-pointer"
          >
            Create an account
          </button>
        </p>
      )}
    </form>
  );
}

export function SignupForm({
  returnTo = "/",
  onSuccess,
  onSwitchToLogin,
}: {
  returnTo?: string;
  onSuccess?: () => void;
  onSwitchToLogin?: () => void;
}) {
  const router = useRouter();
  const { setUser } = useAuth();
  const [showPw, setShowPw] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
  });

  const pwVal = useWatch({ control, name: "password", defaultValue: "" }) || "";
  const strength = passwordStrength(pwVal);

  const onSubmit = async (values: SignupValues) => {
    setServerError(null);
    try {
      const user = await apiFetch<User>("/auth/signup", {
        method: "POST",
        body: JSON.stringify(values),
      });
      setUser(user);
      toast.success(`Account created! Welcome, ${user.name}.`);
      if (onSuccess) {
        onSuccess();
      } else {
        router.push(returnTo || "/");
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not sign up.";
      setServerError(msg);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
      {serverError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--red)]/30 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-[var(--red)]"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{serverError}</span>
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor="signup-name" className="text-xs font-semibold text-[var(--fg)]">
          Full Name *
        </label>
        <Input
          id="signup-name"
          placeholder="Ananya Verma"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? "signup-name-error" : undefined}
          {...register("name")}
        />
        {errors.name && (
          <p id="signup-name-error" className="text-xs text-[var(--red)]">
            {errors.name.message}
          </p>
        )}
      </div>

      <div className="space-y-1">
        <label htmlFor="signup-email" className="text-xs font-semibold text-[var(--fg)]">
          Email *
        </label>
        <Input
          id="signup-email"
          type="email"
          placeholder="ananya@aurora.edu"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "signup-email-error" : undefined}
          {...register("email")}
        />
        {errors.email && (
          <p id="signup-email-error" className="text-xs text-[var(--red)]">
            {errors.email.message}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor="signup-reg" className="text-xs font-semibold text-[var(--fg)]">
            Roll / Reg No. <span className="text-[var(--muted)]">(optional)</span>
          </label>
          <Input id="signup-reg" placeholder="252U1R1204" {...register("reg_no")} />
        </div>
        <div className="space-y-1">
          <label htmlFor="signup-dept" className="text-xs font-semibold text-[var(--fg)]">
            Department <span className="text-[var(--muted)]">(optional)</span>
          </label>
          <Input id="signup-dept" placeholder="Computer Science" {...register("department")} />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="signup-password" className="text-xs font-semibold text-[var(--fg)]">
          Password *
        </label>
        <div className="relative">
          <Input
            id="signup-password"
            type={showPw ? "text" : "password"}
            placeholder="At least 8 characters"
            className="pr-10"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "signup-password-error" : undefined}
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPw((s) => !s)}
            aria-label={showPw ? "Hide password" : "Show password"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--fg)] cursor-pointer"
          >
            {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {pwVal.length > 0 && (
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
              <div
                className={`h-full transition-all duration-200 ${strength.color}`}
                style={{ width: `${strength.score}%` }}
              />
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              Password strength: <span className="font-semibold text-[var(--fg)]">{strength.label}</span>
            </p>
          </div>
        )}
        {errors.password && (
          <p id="signup-password-error" className="text-xs text-[var(--red)]">
            {errors.password.message}
          </p>
        )}
      </div>

      <Button type="submit" variant="amber" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Create Account
      </Button>

      {onSwitchToLogin && (
        <p className="text-center text-xs text-[var(--muted)]">
          Already have an account?{" "}
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="font-semibold text-[var(--teal)] hover:underline cursor-pointer"
          >
            Log in
          </button>
        </p>
      )}
    </form>
  );
}
