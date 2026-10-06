import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeWhatsapp } from "@/lib/phone";

// Every host needs a WhatsApp number on file. New sign-ups give one on the
// sign-up form (saved here on first visit); everyone else, including Google
// sign-ups, sees this prompt and can't use the dashboard until they add one.
export function WhatsAppGate({ onSignOut }: { onSignOut: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const autoSaved = useRef(false);

  const { data: hasNumber, isLoading } = useQuery({
    queryKey: ["my-whatsapp", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("host_contacts" as any).select("user_id").eq("user_id", user!.id).maybeSingle();
      if (error) throw error;
      return !!data;
    },
    staleTime: Infinity,
  });

  const save = useMutation({
    mutationFn: async (e164: string) => {
      const { error } = await supabase.rpc("set_my_whatsapp" as any, { _whatsapp: e164 });
      if (error) throw error;
    },
    onSuccess: () => qc.setQueryData(["my-whatsapp", user?.id], true),
    onError: (e: Error) => setError(e.message),
  });

  // Number given at sign-up: save it without asking again.
  const fromSignup = normalizeWhatsapp(String(user?.user_metadata?.whatsapp ?? ""));
  useEffect(() => {
    if (hasNumber === false && fromSignup && !autoSaved.current) {
      autoSaved.current = true;
      save.mutate(fromSignup);
    }
  }, [hasNumber, fromSignup]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user || isLoading || hasNumber !== false) return null;
  if (fromSignup && (save.isPending || !autoSaved.current)) return null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const e164 = normalizeWhatsapp(value);
    if (!e164) return setError("Enter a valid number, like 0803 123 4567. Outside Nigeria, start with your country code (+44…).");
    setError(null);
    save.mutate(e164);
  }

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-background/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="wa-gate-title">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-card">
        <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-[#25D366]/15 text-[#25D366]">
          <MessageCircle className="h-5 w-5" />
        </div>
        <h2 id="wa-gate-title" className="text-xl font-semibold">Add your WhatsApp number</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          We use WhatsApp to reach you quickly about your account, payments and your webinars. It takes ten seconds.
        </p>
        <label htmlFor="wa-gate-number" className="mt-5 block text-xs font-medium text-muted-foreground">WhatsApp number</label>
        <Input
          id="wa-gate-number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          autoFocus
          value={value}
          onChange={(e) => { setValue(e.target.value); setError(null); }}
          placeholder="0803 123 4567"
          className="mt-1.5 h-11 text-base"
        />
        {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
        <p className="mt-3 text-xs text-muted-foreground">
          By saving, you agree that Convo can message you on WhatsApp about your account, webinars and product tips. Reply STOP anytime to opt out.
        </p>
        <Button type="submit" className="mt-5 h-11 w-full" disabled={save.isPending || !value.trim()}>
          {save.isPending ? "Saving…" : "Save and continue"}
        </Button>
        <button type="button" onClick={onSignOut} className="mt-3 w-full text-center text-xs text-muted-foreground hover:text-foreground">
          Sign out
        </button>
      </form>
    </div>
  );
}
