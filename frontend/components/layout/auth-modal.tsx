"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { LoginForm, SignupForm } from "@/components/forms/auth-forms";

export function AuthModal() {
  const { authModalOpen, authModalMode, openAuthModal, closeAuthModal } = useAuth();

  return (
    <Dialog.Root open={authModalOpen} onOpenChange={(o) => !o && closeAuthModal()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-2xl">
          <div className="flex items-center justify-between mb-4">
            <Dialog.Title className="font-display text-xl font-bold text-[var(--fg)]">
              {authModalMode === "login" ? "Welcome back" : "Create your campus account"}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close modal"
                className="rounded-lg p-1 text-[var(--muted)] hover:bg-[var(--border)]/50"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Authenticate to report lost or found items and verify ownership.
          </Dialog.Description>
          {authModalMode === "login" ? (
            <LoginForm
              onSuccess={closeAuthModal}
              onSwitchToSignup={() => openAuthModal("signup")}
            />
          ) : (
            <SignupForm
              onSuccess={closeAuthModal}
              onSwitchToLogin={() => openAuthModal("login")}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
